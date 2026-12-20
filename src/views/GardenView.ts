// The garden page: the garden in its own box (zoomable, always centred) with a floating panel of
// filters and display options like the graph view's, and a sortable list of the notes below.
import { debounce, ItemView, Menu, setIcon, setTooltip, TFile, WorkspaceLeaf } from 'obsidian';
import type PersonalGardenPlugin from '../main';
import {
	countByStatus, EMPTY_FILTER, fitIconSize, GardenFilter, GardenNote, isEmptyFilter, matchesFilter, normalizeFilter,
	SortKey, sortNotes, UNPLANTED,
} from '../model';
import { drawGarden } from '../render';
import { addStatusItems, openNote, relativeTime, statusIcon } from '../ui';
import { GardenPanel, PanelHost } from './GardenPanel';

export const GARDEN_VIEW = 'personal-garden-view';

const LIST_PAGE = 200;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 8;

export class GardenView extends ItemView implements PanelHost {
	private seed = Math.floor(Math.random() * 1e9);
	private listLimit = LIST_PAGE;
	private legendEl!: HTMLElement;
	private stageEl!: HTMLElement;
	private hostEl!: HTMLElement;
	private openBtn!: HTMLElement;
	private zoomBadge!: HTMLElement;
	private listEl!: HTMLElement;
	private panel!: GardenPanel;
	private field: HTMLElement | null = null;
	/** The zoom the garden was last drawn at; a gesture scales the drawing until it's redrawn. */
	private drawnZoom = 1;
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

		this.stageEl = root.createDiv({ cls: 'pg-stage' });
		this.hostEl = this.stageEl.createDiv({ cls: 'pg-host' });
		this.panel = new GardenPanel(this.stageEl, this);
		this.openBtn = this.stageEl.createDiv({ cls: 'clickable-icon pg-panel-open' });
		setIcon(this.openBtn, 'settings');
		setTooltip(this.openBtn, 'Filters and display');
		this.openBtn.addEventListener('click', () => {
			this.page.panelOpen = true;
			this.showPanel();
			this.persist();
		});
		this.zoomBadge = this.stageEl.createDiv({ cls: 'pg-zoom-badge' });
		this.zoomBadge.addEventListener('click', () => this.setZoom(1));
		setTooltip(this.zoomBadge, 'Zoom: scroll or pinch over the garden. Click to fit.');
		this.listEl = root.createDiv({ cls: 'pg-list' });

		this.setupGestures();
		this.showPanel();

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

	// ---- PanelHost ----------------------------------------------------------------------------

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

	closePanel(): void {
		this.page.panelOpen = false;
		this.showPanel();
		this.persist();
	}

	/** Sets the zoom (1 = the whole garden fits the box). Scales the drawing at once; redraws crisply after. */
	setZoom(z: number): void {
		const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
		this.page.zoom = zoom;
		if (this.field) this.field.style.transform = `scale(${zoom / this.drawnZoom})`;
		this.updateZoomBadge();
		this.panel.syncZoom();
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
		this.panel.render();
		this.refresh();
		this.persist();
	}

	// ---- layout -------------------------------------------------------------------------------

	private showPanel(): void {
		const open = this.page.panelOpen;
		this.panel.el.toggle(open);
		this.openBtn.toggle(!open);
		if (open) this.panel.render();
	}

	/** The garden box: most of the pane's height, so the list starts just below it. */
	private sizeStage(): void {
		const h = this.contentEl.clientHeight || 600;
		this.stageEl.style.height = `${Math.max(320, Math.round(h * 0.7))}px`;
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
		this.renderLegend(matching);
		this.drawGardenOnly(matching);
		this.renderList(matching);
		if (this.page.panelOpen) {
			if (this.panel.busy) this.panel.update();
			else this.panel.render();
		}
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
		const h = this.hostEl.clientHeight || 500;
		this.hostEl.empty();
		this.field = null;
		this.updateZoomBadge();
		if (!pictured.length) {
			this.hostEl.createDiv({
				cls: 'pg-empty',
				text: this.allNotes().length ? 'Nothing here matches the filters.' : 'Your garden is empty. Give a note a status to plant it.',
			});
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
		// Centred in the box; when zoomed in past the box, its edges are cut off evenly (no panning).
		field.style.left = `${Math.round((w - field.offsetWidth) / 2)}px`;
		field.style.top = `${Math.round((h - field.offsetHeight) / 2)}px`;
		this.field = field;
		this.drawnZoom = this.page.zoom;
	}

	/** The status counts above the garden. Click to show only a stage; shift-click to add one. */
	private renderLegend(matching: GardenNote[]): void {
		const el = this.legendEl;
		el.empty();
		const all = this.allNotes();
		const counts = countByStatus(all);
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
			chip.createSpan({ cls: 'pg-chip-count', text: filtering ? `${matchCounts.get(c.id) ?? 0}/${total}` : String(total) });
			chip.createSpan({ cls: 'pg-chip-name', text: c.name });
			setTooltip(chip, `${c.desc}\nClick to show only these; shift-click to add to the selection.`);
			chip.addEventListener('click', (evt) => {
				const multi = evt.shiftKey || evt.metaKey || evt.ctrlKey;
				f.statuses = multi
					? (f.statuses.includes(c.id) ? f.statuses.filter((x) => x !== c.id) : [...f.statuses, c.id])
					: (f.statuses.length === 1 && f.statuses[0] === c.id ? [] : [c.id]);
				this.changed();
			});
		}
		if (!isEmptyFilter(f)) {
			const clear = el.createEl('button', { cls: 'pg-chip pg-chip-clear', text: 'Clear filters' });
			clear.addEventListener('click', () => {
				this.page.filter = { ...EMPTY_FILTER, statuses: [], folders: [], tags: [] };
				this.changed();
				this.panel.render();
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
		const table = el.createEl('table', { cls: 'pg-table' });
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
				this.panel.render();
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
		const btn = stTd.createEl('button', { cls: 'pg-status-btn clickable-icon' });
		statusIcon(this.app, btn, status, 18);
		setTooltip(btn, `${status === UNPLANTED ? 'Unplanted' : status?.name ?? n.status}: click to change`);
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.rowMenu(evt, n);
		});
		const nameTd = tr.createEl('td', { cls: 'pg-col-name' });
		const link = nameTd.createEl('a', { cls: 'internal-link', text: n.name, attr: { href: n.path, 'data-href': n.path } });
		link.addEventListener('click', (evt) => {
			evt.preventDefault();
			void openNote(this.app, n.path, evt);
		});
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
