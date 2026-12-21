// The garden page: status buttons with their counts, display options, the garden in its own box
// (zoomable, always centred), filter and sort controls, and a sortable list of the notes below.
import { debounce, ItemView, Menu, Platform, setIcon, setTooltip, TFile, WorkspaceLeaf } from 'obsidian';
import type PersonalGardenPlugin from '../main';
import {
	countByStatus, EMPTY_FILTER, fitIconSize, GardenFilter, GardenNote, isEmptyFilter, matchesFilter, normalizeFilter,
	SortKey, sortNotes, UNPLANTED,
} from '../model';
import { drawGarden } from '../render';
import { addStatusItems, openNote, relativeTime, statusIcon } from '../ui';
import { ControlsHost, GardenControls } from './GardenControls';

export const GARDEN_VIEW = 'personal-garden-view';

const LIST_PAGE = 200;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 8;
/** The garden box is never shorter than this. */
const MIN_STAGE_H = 160;
/** Room above and below the garden in its box. */
const STAGE_PAD = 12;

export class GardenView extends ItemView implements ControlsHost {
	private seed = Math.floor(Math.random() * 1e9);
	private listLimit = LIST_PAGE;
	private stageEl!: HTMLElement;
	private hostEl!: HTMLElement;
	private legendEl!: HTMLElement;
	private zoomBadge!: HTMLElement;
	private listEl!: HTMLElement;
	private controls!: GardenControls;
	private field: HTMLElement | null = null;
	/** The zoom the garden was last drawn at; a gesture scales the drawing until it's redrawn. */
	private drawnZoom = 1;
	/** The tallest the garden box may be (70% of the pane); it's shorter when the garden is. */
	private maxStageH = 500;
	/** Where the plants are in the last drawing (field coordinates), and their size at 100%. */
	private drawn: { x: number; y: number; w: number; h: number; w1: number; h1: number } | null = null;
	/** Set when the garden changed while this tab was hidden: redrawn when it's shown again. */
	private dirty = false;

	private readonly refreshSoon = debounce(() => {
		if (!this.containerEl.isShown()) this.dirty = true;
		else this.refresh();
	}, 150, true);
	/** Redraws crisply at the new zoom once a zoom gesture pauses. */
	private readonly settleZoom = debounce(() => this.drawGardenOnly(), 180, true);
	private readonly persist = debounce(() => void this.plugin.savePageState(), 500, true);

	constructor(leaf: WorkspaceLeaf, readonly plugin: PersonalGardenPlugin) {
		super(leaf);
		this.navigation = true;
	}

	getViewType(): string { return GARDEN_VIEW; }
	getDisplayText(): string { return 'Garden'; }
	getIcon(): string { return 'flower-2'; }

	private get page() { return this.plugin.settings.page; }

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass('pg-view');
		const header = root.createDiv({ cls: 'pg-header' });
		header.createEl('h2', { text: 'The Garden', cls: 'pg-title' });
		this.legendEl = header.createDiv({ cls: 'pg-legend' });

		const displayEl = root.createDiv();
		this.stageEl = root.createDiv({ cls: 'pg-stage' });
		this.hostEl = this.stageEl.createDiv({ cls: 'pg-host' });
		this.zoomBadge = this.stageEl.createDiv({ cls: 'pg-zoom-badge' });
		this.zoomBadge.addEventListener('click', () => this.setZoom(1));
		setTooltip(this.zoomBadge, 'Zoom: scroll or pinch over the garden. Click to fit.');
		this.controls = new GardenControls(displayEl, root.createDiv(), this);
		this.listEl = root.createDiv({ cls: 'pg-list' });

		this.setupGestures();
		this.controls.render();

		this.registerEvent(this.plugin.index.on('changed', () => this.refreshSoon()));
		const redrawIfDirty = () => {
			if (this.dirty && this.containerEl.isShown()) this.refresh();
		};
		this.registerEvent(this.app.workspace.on('active-leaf-change', redrawIfDirty));
		this.registerEvent(this.app.workspace.on('layout-change', redrawIfDirty));
		// Redraw when the box changes size (pane resized, sidebar toggled…).
		let lastSize = '';
		const ro = new ResizeObserver(() => {
			const size = `${this.stageEl.clientWidth}x${this.stageEl.clientHeight}`;
			if (size !== lastSize && this.stageEl.clientWidth > 0) {
				lastSize = size;
				this.sizeStage();
				this.refreshSoon();
			}
		});
		ro.observe(this.contentEl);
		this.register(() => ro.disconnect());
		this.sizeStage();
		this.refresh();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	// ---- ControlsHost -------------------------------------------------------------------------

	allNotes(): GardenNote[] {
		return this.plugin.index.notes();
	}

	/** Unplanted notes are only in scope when asked for (included, or filtered for). */
	private wantsUnplanted(): boolean {
		return this.plugin.settings.showUnplanted || this.page.filter.statuses.includes(UNPLANTED);
	}

	inScope(): GardenNote[] {
		const all = this.allNotes();
		return this.wantsUnplanted() ? all : all.filter((n) => n.status !== UNPLANTED);
	}

	changed(): void {
		this.listLimit = LIST_PAGE;
		this.refresh();
		this.persist();
	}

	async settingsChanged(): Promise<void> {
		await this.plugin.saveSettings();
	}

	reshuffle(): void {
		this.seed = Math.floor(Math.random() * 1e9);
		this.drawGardenOnly();
	}

	/** Sets the zoom (1 = the whole garden fits the box). Scales the drawing at once; redraws crisply after. */
	setZoom(z: number): void {
		const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
		this.page.zoom = zoom;
		if (this.field) this.field.style.transform = `scale(${zoom / this.drawnZoom})`;
		this.fitBoxToGarden();
		this.updateZoomBadge();
		this.controls.syncZoom();
		this.settleZoom();
		this.persist();
	}

	// ---- outside callers ----------------------------------------------------------------------

	/** Applies a filter from outside (the sidebar, commands): replaces the current one. */
	applyFilter(filter: Partial<GardenFilter>, sort?: SortKey, desc?: boolean): void {
		this.page.filter = normalizeFilter({ ...EMPTY_FILTER, ...filter });
		if (sort) this.page.sort = sort;
		if (desc !== undefined) this.page.desc = desc;
		this.listLimit = LIST_PAGE;
		this.controls.render();
		this.refresh();
		this.persist();
	}

	// ---- layout -------------------------------------------------------------------------------

	/** The tallest the garden box may be: most of the pane's height, so the list starts just below it. */
	private sizeStage(): void {
		const h = this.contentEl.clientHeight || 600;
		this.maxStageH = Math.max(320, Math.round(h * 0.7));
		if (!this.stageEl.style.height) this.setStageHeight(this.maxStageH);
	}

	private setStageHeight(px: number): void {
		const v = `${px}px`;
		if (this.stageEl.style.height !== v) this.stageEl.style.height = v;
	}

	private updateZoomBadge(): void {
		this.zoomBadge.setText(`${Math.round(this.page.zoom * 100)}%`);
		this.zoomBadge.toggleClass('is-fit', Math.abs(this.page.zoom - 1) < 0.001);
	}

	/**
	 * Zooming: the wheel, a trackpad pinch (Ctrl+wheel on desktop, gesture events on iPad) or a
	 * two-finger pinch on a touch screen. The garden stays centred: there is no panning.
	 */
	private setupGestures(): void {
		const host = this.hostEl;
		this.registerDomEvent(host, 'wheel', (evt: WheelEvent) => {
			evt.preventDefault();
			const k = evt.ctrlKey ? 0.01 : 0.0007; // ~15% per wheel notch; pinches report small deltas
			this.setZoom(this.page.zoom * Math.exp(-evt.deltaY * k));
		}, { passive: false });

		// Safari/iPadOS trackpad pinch.
		let gestureStart = 1;
		const onGesture = (evt: Event & { scale?: number }) => {
			evt.preventDefault();
			if (evt.type === 'gesturestart') gestureStart = this.page.zoom;
			else this.setZoom(gestureStart * (evt.scale ?? 1));
		};
		for (const t of ['gesturestart', 'gesturechange', 'gestureend']) {
			host.addEventListener(t, onGesture as EventListener, { passive: false });
			this.register(() => host.removeEventListener(t, onGesture as EventListener));
		}

		// Two-finger pinch on a touch screen (one finger still scrolls the page).
		const touches = new Map<number, { x: number; y: number }>();
		let pinchStart = 0;
		let pinchZoom = 1;
		const dist = () => {
			const [a, b] = [...touches.values()];
			return Math.hypot(a.x - b.x, a.y - b.y);
		};
		this.registerDomEvent(host, 'pointerdown', (evt: PointerEvent) => {
			if (evt.pointerType !== 'touch') return;
			touches.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
			if (touches.size === 2) {
				pinchStart = dist();
				pinchZoom = this.page.zoom;
			}
		});
		this.registerDomEvent(host, 'pointermove', (evt: PointerEvent) => {
			if (!touches.has(evt.pointerId)) return;
			touches.set(evt.pointerId, { x: evt.clientX, y: evt.clientY });
			if (touches.size === 2 && pinchStart > 0) this.setZoom(pinchZoom * (dist() / pinchStart));
		});
		const end = (evt: PointerEvent) => {
			touches.delete(evt.pointerId);
			if (touches.size < 2) pinchStart = 0;
		};
		this.registerDomEvent(host, 'pointerup', end);
		this.registerDomEvent(host, 'pointercancel', end);
	}

	// ---- drawing ------------------------------------------------------------------------------

	refresh(): void {
		if (!this.hostEl) return;
		this.dirty = false;
		const matching = this.matching();
		this.drawGardenOnly(matching);
		this.renderLegend(matching);
		this.renderList(matching);
		if (this.controls.busy) this.controls.syncZoom();
		else this.controls.render();
	}

	/** Notes in scope that match the filters. */
	private matching(): GardenNote[] {
		const f = this.page.filter;
		return this.inScope().filter((n) => matchesFilter(n, f));
	}

	private drawGardenOnly(matching = this.matching()): void {
		const settings = this.plugin.settings;
		const f = this.page.filter;
		// Which notes go in the picture: statuses drawn in the garden, plus any picked in the filter.
		const shown = new Set(settings.statuses.filter((s) => s.showInGarden).map((s) => s.id));
		if (this.wantsUnplanted()) shown.add(UNPLANTED);
		for (const id of f.statuses) shown.add(id);
		// Looking at unplanted notes only: draw just those, not the whole garden dimmed around them.
		const onlyMatching = this.page.hideOthers || (f.statuses.length > 0 && f.statuses.every((s) => s === UNPLANTED));
		const pictured = (onlyMatching ? matching : this.inScope()).filter((n) => shown.has(n.status));

		const w = this.hostEl.clientWidth || 800;
		// Fitted to the tallest the box may be; the box then shrinks to the garden (see fitStage).
		const h = this.maxStageH - 2;
		this.hostEl.empty();
		this.field = null;
		this.drawn = null;
		this.updateZoomBadge();
		if (!pictured.length) {
			this.hostEl.createDiv({
				cls: 'pg-empty',
				text: this.allNotes().length ? 'Nothing here matches the filters.' : 'Your garden is empty. Give a note a status to plant it.',
			});
			this.setStageHeight(MIN_STAGE_H);
			return;
		}
		const fit = fitIconSize(pictured.length, w, h, settings.tilt, settings.spacing);
		const field = drawGarden(this.plugin, this.hostEl, {
			notes: pictured,
			highlight: isEmptyFilter(f) ? null : new Set(matching.map((n) => n.path)),
			arrangement: settings.arrangement,
			tilt: settings.tilt,
			seed: this.seed,
			iconSize: fit * this.page.zoom,
			spacing: settings.spacing,
			ground: settings.showGround,
			hoverSource: GARDEN_VIEW,
			hoverParent: this,
		});
		// Measured from the plants themselves: the drawing's own box has empty rows and headroom.
		const b = contentBounds(field);
		// A zoom gesture scales the drawing around the plants' centre, so they stay centred.
		field.style.transformOrigin = `${b.x + b.w / 2}px ${b.y + b.h / 2}px`;
		this.field = field;
		this.drawnZoom = this.page.zoom;
		this.drawn = { ...b, w1: b.w / this.page.zoom, h1: b.h / this.page.zoom };
		this.fitBoxToGarden();
	}

	/**
	 * The box grows with the garden as it's zoomed in, until the garden reaches the left and right
	 * edges; from there on its height stays put and the garden runs off all four edges evenly.
	 * Zoomed out, it shrinks with the garden (never below MIN_STAGE_H).
	 */
	private boxHeightFor(zoom: number): number {
		const d = this.drawn;
		if (!d) return this.maxStageH;
		const innerW = this.hostEl.clientWidth || 800;
		// The zoom at which the plants span the box's width (less a margin each side).
		const fullWidth = Math.max(1e-6, (innerW - 2 * STAGE_PAD) / d.w1);
		const z = Math.min(zoom, Math.max(fullWidth, Math.min(zoom, 1)));
		return Math.max(MIN_STAGE_H, Math.round(d.h1 * z + 2 * STAGE_PAD) + 2);
	}

	/** Sizes the box for the current zoom and centres the plants in it (also mid-gesture). */
	private fitBoxToGarden(): void {
		const d = this.drawn;
		if (!d || !this.field) return;
		this.setStageHeight(this.boxHeightFor(this.page.zoom));
		const w = this.hostEl.clientWidth || 800;
		const h = this.hostEl.clientHeight || this.maxStageH;
		// Centred; when zoomed in past the box, its edges are cut off evenly (no panning).
		this.field.style.left = `${Math.round((w - d.w) / 2 - d.x)}px`;
		this.field.style.top = `${Math.round((h - d.h) / 2 - d.y)}px`;
	}

	/** The status buttons: icon, count and name. Click to show only that status; shift-click to add it. */
	private renderLegend(matching: GardenNote[]): void {
		const el = this.legendEl;
		el.empty();
		const counts = countByStatus(this.allNotes());
		const matchCounts = countByStatus(matching);
		const f = this.page.filter;
		const chips: { id: string; name: string; desc: string }[] = this.plugin.settings.statuses
			.map((s) => ({ id: s.id, name: s.name, desc: s.description }));
		if (counts.get(UNPLANTED)) chips.push({ id: UNPLANTED, name: 'Unplanted', desc: 'Notes in watched folders with no status yet' });
		const filtering = !isEmptyFilter({ ...f, statuses: [] });
		for (const c of chips) {
			const total = counts.get(c.id) ?? 0;
			if (!total && c.id !== 'sapling') continue;
			const chip = el.createEl('button', { cls: 'pg-chip' });
			chip.toggleClass('is-active', f.statuses.includes(c.id));
			chip.toggleClass('is-muted', f.statuses.length > 0 && !f.statuses.includes(c.id));
			statusIcon(this.app, chip, c.id === UNPLANTED ? UNPLANTED : this.plugin.index.statusById(c.id), 18);
			const count = chip.createSpan({ cls: 'pg-chip-count', text: String(filtering ? matchCounts.get(c.id) ?? 0 : total) });
			// "/total" is dropped on narrow panes, leaving just the matching count.
			if (filtering) count.createSpan({ cls: 'pg-chip-total', text: `/${total}` });
			chip.createSpan({ cls: 'pg-chip-name', text: c.name });
			// The name is hidden on narrow panes (just icon and count), so it leads the tooltip.
			setTooltip(chip, `${c.name}: ${c.desc}\nClick to show only these; shift-click to add to the selection.`);
			chip.addEventListener('click', (evt) => {
				if (evt.shiftKey || evt.metaKey || evt.ctrlKey) {
					f.statuses = f.statuses.includes(c.id) ? f.statuses.filter((x) => x !== c.id) : [...f.statuses, c.id];
				} else {
					f.statuses = f.statuses.length === 1 && f.statuses[0] === c.id ? [] : [c.id];
				}
				this.changed();
			});
		}
		if (!isEmptyFilter(f)) {
			const clear = el.createEl('button', { cls: 'pg-chip pg-chip-clear' });
			// Just the ✕ on narrow panes (the name is hidden like the status buttons' names).
			setIcon(clear.createSpan({ cls: 'pg-chip-clear-icon' }), 'x');
			clear.createSpan({ cls: 'pg-chip-name', text: 'Clear filters' });
			setTooltip(clear, 'Clear filters');
			clear.addEventListener('click', () => {
				this.page.filter = { ...EMPTY_FILTER, statuses: [], folders: [], tags: [] };
				this.changed();
				this.controls.render();
			});
		}
	}

	private renderList(matching: GardenNote[]): void {
		const el = this.listEl;
		el.empty();
		const head = el.createDiv({ cls: 'pg-list-head' });
		head.createSpan({ cls: 'pg-list-count', text: `${matching.length} note${matching.length === 1 ? '' : 's'}` });
		const desc = this.describeFilter();
		if (desc) head.createSpan({ cls: 'pg-list-desc', text: desc });
		head.createDiv({ cls: 'pg-spacer' });
		const statuses = this.plugin.settings.statuses;
		const sorted = sortNotes(matching, this.page.sort, this.page.desc, statuses);
		// The sort key decides which detail the note's second line shows once its column is hidden
		// (on narrow panes, see the container queries in styles.css).
		const table = el.createEl('table', { cls: `pg-table pg-sort-${this.page.sort}` });
		const thead = table.createEl('thead').createEl('tr');
		const cols: [SortKey, string][] = [['status', ''], ['name', 'Note'], ['folder', 'Folder'], ['links', 'Links'], ['modified', 'Modified'], ['created', 'Created']];
		for (const [key, label] of cols) {
			const th = thead.createEl('th', { cls: `pg-col-${key}` });
			th.setText(label || 'Status');
			if (this.page.sort === key) th.createSpan({ cls: 'pg-sort', text: this.page.desc ? ' ↓' : ' ↑' });
			th.addEventListener('click', () => {
				if (this.page.sort === key) this.page.desc = !this.page.desc;
				else {
					this.page.sort = key;
					this.page.desc = key === 'modified' || key === 'created' || key === 'links';
				}
				this.changed();
				this.controls.render();
			});
		}
		const tbody = table.createEl('tbody');

		const rows = sorted.slice(0, this.listLimit);
		if (this.page.groupBy === 'none') {
			for (const n of rows) this.renderRow(tbody, n);
		} else {
			const key = (n: GardenNote) => this.page.groupBy === 'status' ? n.status : (n.folder || '/');
			const groups = new Map<string, GardenNote[]>();
			for (const n of rows) {
				const k = key(n);
				if (!groups.has(k)) groups.set(k, []);
				groups.get(k)!.push(n);
			}
			let keys = [...groups.keys()];
			if (this.page.groupBy === 'status') {
				const order = (id: string) => { const i = statuses.findIndex((s) => s.id === id); return i < 0 ? 99 : i; };
				keys.sort((a, b) => order(a) - order(b));
			} else keys = keys.sort((a, b) => a.localeCompare(b));
			for (const k of keys) {
				const tr = tbody.createEl('tr', { cls: 'pg-group-row' });
				const td = tr.createEl('td', { attr: { colspan: String(cols.length) } });
				if (this.page.groupBy === 'status') {
					const st = k === UNPLANTED ? UNPLANTED : this.plugin.index.statusById(k);
					statusIcon(this.app, td, st, 16);
					td.createSpan({ text: ` ${k === UNPLANTED ? 'Unplanted' : (st as { name?: string })?.name ?? k}` });
				} else td.setText(k);
				td.createSpan({ cls: 'pg-group-count', text: `  ${groups.get(k)!.length}` });
				for (const n of groups.get(k)!) this.renderRow(tbody, n);
			}
		}
		if (sorted.length > this.listLimit) {
			const more = el.createEl('button', { cls: 'pg-more', text: `Show more (${sorted.length - this.listLimit} left)` });
			more.addEventListener('click', () => {
				this.listLimit += LIST_PAGE * 2;
				this.refresh();
			});
		}
	}

	private describeFilter(): string {
		const f = this.page.filter;
		const parts: string[] = [];
		if (f.folders.length) parts.push(`in ${f.folders.join(' or ')}`);
		if (f.tags.length) parts.push(`tagged ${f.tags.map((t) => '#' + t).join(' or ')}`);
		if (f.query.trim()) parts.push(`matching “${f.query.trim()}”`);
		return parts.join(', ');
	}

	private renderRow(tbody: HTMLElement, n: GardenNote): void {
		const tr = tbody.createEl('tr', { cls: 'pg-row', attr: { 'data-path': n.path } });
		const status = n.status === UNPLANTED ? UNPLANTED : this.plugin.index.statusById(n.status);
		const stTd = tr.createEl('td', { cls: 'pg-col-status' });
		// Just an icon: a click (or tap) does nothing, so a status is never changed by accident;
		// right-clicking the row (the icon included) opens the change-status menu.
		const icon = stTd.createSpan({ cls: 'pg-status-icon' });
		statusIcon(this.app, icon, status, 18);
		const stName = status === UNPLANTED ? 'Unplanted' : status?.name ?? n.status;
		setTooltip(icon, Platform.isMobile ? stName : `${stName}: right-click to change`);
		const nameTd = tr.createEl('td', { cls: 'pg-col-name' });
		const link = nameTd.createEl('a', { cls: 'internal-link', text: n.name, attr: { href: n.path, 'data-href': n.path } });
		link.addEventListener('click', (evt) => {
			evt.preventDefault();
			void openNote(this.app, n.path, evt);
		});
		// Shown under the name on narrow panes, where the Folder and later columns are hidden.
		const meta = nameTd.createDiv({ cls: 'pg-row-meta' });
		meta.createSpan({ cls: 'pg-meta-folder', text: n.folder || '/' });
		const extra = this.page.sort === 'links' ? `${n.links} link${n.links === 1 ? '' : 's'}`
			: this.page.sort === 'created' ? `created ${relativeTime(n.ctime)}`
				: relativeTime(n.mtime);
		meta.createSpan({ cls: 'pg-meta-extra', text: extra });
		link.addEventListener('mouseover', (evt) => {
			this.app.workspace.trigger('hover-link', { event: evt, source: GARDEN_VIEW, hoverParent: this, targetEl: link, linktext: n.path });
		});
		tr.createEl('td', { cls: 'pg-col-folder', text: n.folder || '/' });
		tr.createEl('td', { cls: 'pg-col-links', text: String(n.links) });
		tr.createEl('td', { cls: 'pg-col-modified', text: relativeTime(n.mtime), attr: { title: new Date(n.mtime).toLocaleString() } });
		tr.createEl('td', { cls: 'pg-col-created', text: relativeTime(n.ctime), attr: { title: new Date(n.ctime).toLocaleString() } });
		tr.addEventListener('contextmenu', (evt) => {
			evt.preventDefault();
			this.rowMenu(evt, n);
		});
	}

	private rowMenu(evt: MouseEvent, n: GardenNote): void {
		const f = this.app.vault.getAbstractFileByPath(n.path);
		if (!(f instanceof TFile)) return;
		const menu = new Menu();
		addStatusItems(menu, this.plugin, [f]);
		menu.addSeparator();
		menu.addItem((it) => it.setTitle('Open in new tab').setIcon('file-plus').onClick(() => this.app.workspace.getLeaf('tab').openFile(f)));
		menu.showAtMouseEvent(evt);
	}
}

/** Where the plants (and ground tiles) actually are inside a freshly drawn (unscaled) garden field. */
function contentBounds(field: HTMLElement): { x: number; y: number; w: number; h: number } {
	const f = field.getBoundingClientRect();
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	field.querySelectorAll('.pg-sprite, .pg-tile').forEach((c) => {
		const r = c.getBoundingClientRect();
		if (!r.height) return;
		x0 = Math.min(x0, r.left);
		y0 = Math.min(y0, r.top);
		x1 = Math.max(x1, r.right);
		y1 = Math.max(y1, r.bottom);
	});
	if (x0 === Infinity) return { x: 0, y: 0, w: f.width, h: f.height };
	return { x: x0 - f.left, y: y0 - f.top, w: x1 - x0, h: y1 - y0 };
}
