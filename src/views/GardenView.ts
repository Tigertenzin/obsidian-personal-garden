// The garden page: the picture, a filter bar, and a sortable list of the notes below it.
import { debounce, ItemView, Menu, setIcon, setTooltip, TFile, ViewStateResult, WorkspaceLeaf } from 'obsidian';
import type PersonalGardenPlugin from '../main';
import type { Arrangement } from '../settings';
import {
	countByStatus, EMPTY_FILTER, GardenFilter, GardenNote, isEmptyFilter, matchesFilter, SortKey, sortNotes, UNPLANTED,
} from '../model';
import { drawGarden, fitTileWidth } from '../render';
import { addStatusItems, openNote, relativeTime, statusIcon } from '../ui';

export const GARDEN_VIEW = 'personal-garden-view';

type GroupBy = 'none' | 'status' | 'folder';

interface GardenViewState {
	filter: GardenFilter;
	hideOthers: boolean;
	arrangement: Arrangement | null;
	seed: number;
	/** Tile width in px, or 0 to fit the pane. */
	zoom: number;
	sort: SortKey;
	desc: boolean;
	groupBy: GroupBy;
}

const LIST_PAGE = 200;

interface Preset {
	name: string;
	description: string;
	apply: (s: GardenViewState) => void;
}

const PRESETS: Preset[] = [
	{
		name: 'Everything', description: 'Clear all filters',
		apply: (s) => { s.filter = { ...EMPTY_FILTER }; s.sort = 'modified'; s.desc = true; },
	},
	{
		name: 'Needs tending', description: 'Saplings and notes to prune, longest-untouched first',
		apply: (s) => { s.filter = { ...EMPTY_FILTER, statuses: ['sapling', 'pruning'] }; s.sort = 'modified'; s.desc = false; },
	},
	{
		name: 'Saplings', description: 'Fledgling ideas, longest-untouched first',
		apply: (s) => { s.filter = { ...EMPTY_FILTER, statuses: ['sapling'] }; s.sort = 'modified'; s.desc = false; },
	},
	{
		name: 'Lonely saplings', description: 'Saplings and sprouts with the fewest links',
		apply: (s) => { s.filter = { ...EMPTY_FILTER, statuses: ['sapling', 'sprout'] }; s.sort = 'links'; s.desc = false; },
	},
	{
		name: 'Unplanted', description: 'Notes in watched folders that have no status yet',
		apply: (s) => { s.filter = { ...EMPTY_FILTER, statuses: [UNPLANTED] }; s.sort = 'created'; s.desc = true; },
	},
	{
		name: 'Recently tended', description: 'Everything, most recently modified first',
		apply: (s) => { s.filter = { ...EMPTY_FILTER }; s.sort = 'modified'; s.desc = true; },
	},
];

export class GardenView extends ItemView {
	private state: GardenViewState = {
		filter: { ...EMPTY_FILTER },
		hideOthers: false,
		arrangement: null,
		seed: Math.floor(Math.random() * 1e9),
		zoom: 0,
		sort: 'modified',
		desc: true,
		groupBy: 'none',
	};
	private listLimit = LIST_PAGE;
	private toolbarEl!: HTMLElement;
	private legendEl!: HTMLElement;
	private gardenEl!: HTMLElement;
	private listEl!: HTMLElement;
	private searchInput!: HTMLInputElement;
	private lastWidth = 0;

	/** Set when the garden changed while this tab was hidden: redrawn when it's shown again. */
	private dirty = false;
	private readonly refreshSoon = debounce(() => {
		if (!this.containerEl.isShown()) this.dirty = true;
		else this.refresh();
	}, 150, true);

	constructor(leaf: WorkspaceLeaf, private plugin: PersonalGardenPlugin) {
		super(leaf);
		this.navigation = true;
	}

	getViewType(): string { return GARDEN_VIEW; }
	getDisplayText(): string { return 'Garden'; }
	getIcon(): string { return 'flower-2'; }

	getState(): Record<string, unknown> {
		return { ...super.getState(), garden: this.state };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const saved = (state as { garden?: Partial<GardenViewState> })?.garden;
		if (saved) {
			this.state = { ...this.state, ...saved, filter: { ...EMPTY_FILTER, ...(saved.filter ?? {}) } };
			if (this.searchInput) this.searchInput.value = this.state.filter.query;
			this.refresh();
		}
		await super.setState(state, result);
	}

	async onOpen(): Promise<void> {
		const root = this.contentEl;
		root.empty();
		root.addClass('pg-view');
		const header = root.createDiv({ cls: 'pg-header' });
		header.createEl('h2', { text: 'The Garden', cls: 'pg-title' });
		this.legendEl = header.createDiv({ cls: 'pg-legend' });
		this.toolbarEl = root.createDiv({ cls: 'pg-toolbar' });
		this.gardenEl = root.createDiv({ cls: 'pg-garden' });
		this.listEl = root.createDiv({ cls: 'pg-list' });
		this.buildToolbar();

		this.registerEvent(this.plugin.index.on('changed', () => this.refreshSoon()));
		const redrawIfDirty = () => {
			if (this.dirty && this.containerEl.isShown()) this.refresh();
		};
		this.registerEvent(this.app.workspace.on('active-leaf-change', redrawIfDirty));
		this.registerEvent(this.app.workspace.on('layout-change', redrawIfDirty));
		this.registerEvent(this.app.workspace.on('resize', () => {
			const w = this.gardenEl.clientWidth;
			if (this.state.zoom === 0 && Math.abs(w - this.lastWidth) > 30) this.refreshSoon();
		}));
		this.refresh();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	/** Applies a filter from outside (commands, the sidebar). */
	applyFilter(filter: Partial<GardenFilter>, sort?: SortKey, desc?: boolean): void {
		this.state.filter = { ...EMPTY_FILTER, ...filter };
		if (sort) this.state.sort = sort;
		if (desc !== undefined) this.state.desc = desc;
		this.searchInput.value = this.state.filter.query;
		this.listLimit = LIST_PAGE;
		this.refresh();
		this.app.workspace.requestSaveLayout();
	}

	private setFilter(patch: Partial<GardenFilter>): void {
		this.state.filter = { ...this.state.filter, ...patch };
		this.listLimit = LIST_PAGE;
		this.refresh();
		this.app.workspace.requestSaveLayout();
	}

	private buildToolbar(): void {
		const bar = this.toolbarEl;
		bar.empty();

		const search = bar.createDiv({ cls: 'pg-search' });
		setIcon(search.createSpan({ cls: 'pg-search-icon' }), 'search');
		this.searchInput = search.createEl('input', {
			type: 'search', placeholder: 'Filter by name, folder or #tag…', value: this.state.filter.query,
		});
		const onSearch = debounce(() => this.setFilter({ query: this.searchInput.value }), 200, true);
		this.searchInput.addEventListener('input', onSearch);

		this.toolButton(bar, 'folder', 'Folder', (evt) => this.folderMenu(evt), 'pg-folder-btn');
		this.toolButton(bar, 'tag', 'Tag', (evt) => this.tagMenu(evt), 'pg-tag-btn');
		this.toolButton(bar, 'list-filter', 'Presets', (evt) => {
			const menu = new Menu();
			for (const p of PRESETS) {
				menu.addItem((it) => it.setTitle(p.name).onClick(() => {
					p.apply(this.state);
					this.searchInput.value = this.state.filter.query;
					this.listLimit = LIST_PAGE;
					this.refresh();
					this.app.workspace.requestSaveLayout();
				}));
			}
			menu.showAtMouseEvent(evt);
		});
		bar.createDiv({ cls: 'pg-spacer' });
		this.toolButton(bar, 'eye-off', 'Hide notes that don’t match (instead of dimming them)', () => {
			this.state.hideOthers = !this.state.hideOthers;
			this.refresh();
		}, 'pg-hide-btn');
		this.toolButton(bar, 'layout-grid', 'Arrange the garden', (evt) => {
			const menu = new Menu();
			const opts: [Arrangement, string][] = [
				['random', 'Scattered (random)'], ['status', 'By status'], ['folder', 'By folder'],
				['modified', 'By last modified'], ['created', 'By created'],
			];
			const cur = this.state.arrangement ?? this.plugin.settings.arrangement;
			for (const [v, label] of opts) {
				menu.addItem((it) => it.setTitle(label).setChecked(cur === v).onClick(() => {
					this.state.arrangement = v;
					this.refresh();
				}));
			}
			menu.showAtMouseEvent(evt);
		});
		this.toolButton(bar, 'shuffle', 'Reshuffle', () => {
			this.state.seed = Math.floor(Math.random() * 1e9);
			this.refresh();
		});
		this.toolButton(bar, 'zoom-out', 'Smaller', () => this.zoomBy(-4));
		this.toolButton(bar, 'zoom-in', 'Bigger', () => this.zoomBy(4));
		this.toolButton(bar, 'maximize', 'Fit to pane', () => { this.state.zoom = 0; this.refresh(); });
	}

	private zoomBy(d: number): void {
		const cur = this.state.zoom || this.currentAutoTile;
		this.state.zoom = Math.max(8, Math.min(96, cur + d));
		this.refresh();
	}

	private currentAutoTile = 24;

	private toolButton(parent: HTMLElement, icon: string, tip: string, onClick: (evt: MouseEvent) => void, cls = ''): HTMLElement {
		const b = parent.createEl('button', { cls: 'clickable-icon pg-tool ' + cls });
		setIcon(b, icon);
		setTooltip(b, tip);
		b.addEventListener('click', onClick);
		return b;
	}

	private folderMenu(evt: MouseEvent): void {
		const counts = new Map<string, number>();
		for (const n of this.inScope()) {
			// Count every ancestor folder, so parents can be picked too.
			const parts = n.folder ? n.folder.split('/') : [];
			for (let i = 1; i <= parts.length; i++) {
				const f = parts.slice(0, i).join('/');
				counts.set(f, (counts.get(f) ?? 0) + 1);
			}
		}
		const menu = new Menu();
		menu.addItem((it) => it.setTitle('All folders').setChecked(!this.state.filter.folder)
			.onClick(() => this.setFilter({ folder: '' })));
		const folders = [...counts.keys()].sort((a, b) => a.localeCompare(b));
		for (const f of folders) {
			const depth = f.split('/').length - 1;
			if (depth > 1) continue; // two levels is plenty for a menu
			menu.addItem((it) => it.setTitle(`${'   '.repeat(depth)}${f.split('/').pop()}  (${counts.get(f)})`)
				.setChecked(this.state.filter.folder === f).onClick(() => this.setFilter({ folder: f })));
		}
		menu.showAtMouseEvent(evt);
	}

	/** Unplanted notes are only in scope when asked for (shown in the garden, or filtered for). */
	private wantsUnplanted(): boolean {
		return this.plugin.settings.showUnplanted || this.state.filter.statuses.includes(UNPLANTED);
	}

	private inScope(): GardenNote[] {
		const all = this.plugin.index.notes();
		return this.wantsUnplanted() ? all : all.filter((n) => n.status !== UNPLANTED);
	}

	private tagMenu(evt: MouseEvent): void {
		const counts = new Map<string, number>();
		const statusTags = new Set(this.plugin.settings.statuses.map((s) => s.tag.toLowerCase()));
		for (const n of this.inScope()) {
			for (const t of n.tags) {
				if (statusTags.has(t.toLowerCase())) continue;
				counts.set(t, (counts.get(t) ?? 0) + 1);
			}
		}
		const menu = new Menu();
		menu.addItem((it) => it.setTitle('All tags').setChecked(!this.state.filter.tag)
			.onClick(() => this.setFilter({ tag: '' })));
		const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30);
		for (const [t, c] of top) {
			menu.addItem((it) => it.setTitle(`#${t}  (${c})`).setChecked(this.state.filter.tag === t)
				.onClick(() => this.setFilter({ tag: t })));
		}
		menu.showAtMouseEvent(evt);
	}

	refresh(): void {
		if (!this.gardenEl) return;
		this.dirty = false;
		const settings = this.plugin.settings;
		const all = this.plugin.index.notes();
		const f = this.state.filter;

		// Which notes go in the picture: statuses shown in the garden; unplanted only when asked for.
		const showStatus = new Set(settings.statuses.filter((s) => s.showInGarden).map((s) => s.id));
		const wantsUnplanted = this.wantsUnplanted();
		if (wantsUnplanted) showStatus.add(UNPLANTED);
		// A status picked in the filter is always drawn, even if normally hidden from the picture.
		for (const id of f.statuses) showStatus.add(id);

		// Unplanted notes only join the list and picture when asked for (they can be many).
		const matching = all.filter((n) => (n.status !== UNPLANTED || wantsUnplanted) && matchesFilter(n, f));
		const matchSet = new Set(matching.map((n) => n.path));
		// Looking at unplanted notes: draw just those, not the whole garden dimmed around them.
		const onlyMatching = this.state.hideOthers || f.statuses.includes(UNPLANTED);
		const pictured = (onlyMatching ? matching : all).filter((n) => showStatus.has(n.status));

		this.renderLegend(all, matching);
		this.renderToolbarState();

		const width = this.gardenEl.clientWidth || this.contentEl.clientWidth || 800;
		this.lastWidth = width;
		this.currentAutoTile = fitTileWidth(pictured.length, width);
		const tileW = this.state.zoom || this.currentAutoTile;
		const scrollTop = this.contentEl.scrollTop;
		if (!pictured.length) {
			this.gardenEl.empty();
			this.gardenEl.createDiv({ cls: 'pg-empty', text: all.length ? 'Nothing here matches the filter.' : 'Your garden is empty. Give a note a status to plant it.' });
		} else {
			drawGarden(this.plugin, this.gardenEl, {
				notes: pictured,
				highlight: isEmptyFilter(f) ? null : matchSet,
				arrangement: this.state.arrangement ?? settings.arrangement,
				tilt: settings.tilt,
				ground: settings.showGround,
				seed: this.state.seed,
				tileW,
				hoverSource: GARDEN_VIEW,
				hoverParent: this,
			});
		}
		this.renderList(matching);
		this.contentEl.scrollTop = scrollTop;
	}

	private renderToolbarState(): void {
		const f = this.state.filter;
		const folderBtn = this.toolbarEl.querySelector('.pg-folder-btn') as HTMLElement | null;
		const tagBtn = this.toolbarEl.querySelector('.pg-tag-btn') as HTMLElement | null;
		const hideBtn = this.toolbarEl.querySelector('.pg-hide-btn') as HTMLElement | null;
		folderBtn?.toggleClass('is-active', !!f.folder);
		tagBtn?.toggleClass('is-active', !!f.tag);
		hideBtn?.toggleClass('is-active', this.state.hideOthers);
		if (folderBtn) setTooltip(folderBtn, f.folder ? `Folder: ${f.folder}` : 'Folder');
		if (tagBtn) setTooltip(tagBtn, f.tag ? `Tag: #${f.tag}` : 'Tag');
	}

	/** The status chips: icon, name and count. Click to filter by a status; shift-click to add to the filter. */
	private renderLegend(all: GardenNote[], matching: GardenNote[]): void {
		const el = this.legendEl;
		el.empty();
		const counts = countByStatus(all);
		const matchCounts = countByStatus(matching);
		const f = this.state.filter;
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
			const shown = filtering ? `${matchCounts.get(c.id) ?? 0}/${total}` : String(total);
			chip.createSpan({ cls: 'pg-chip-count', text: shown });
			chip.createSpan({ cls: 'pg-chip-name', text: c.name });
			setTooltip(chip, `${c.desc}\nClick to show only these; shift-click to add to the selection.`);
			chip.addEventListener('click', (evt) => {
				let next: string[];
				if (evt.shiftKey || evt.metaKey || evt.ctrlKey) {
					next = f.statuses.includes(c.id) ? f.statuses.filter((x) => x !== c.id) : [...f.statuses, c.id];
				} else {
					next = f.statuses.length === 1 && f.statuses[0] === c.id ? [] : [c.id];
				}
				this.setFilter({ statuses: next });
			});
		}
		if (!isEmptyFilter(f)) {
			const clear = el.createEl('button', { cls: 'pg-chip pg-chip-clear', text: 'Clear filters' });
			clear.addEventListener('click', () => {
				this.searchInput.value = '';
				this.setFilter({ ...EMPTY_FILTER });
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
		const group = head.createEl('select', { cls: 'dropdown pg-group' });
		for (const [v, label] of [['none', 'No grouping'], ['status', 'Group by status'], ['folder', 'Group by folder']] as const) {
			group.createEl('option', { value: v, text: label });
		}
		group.value = this.state.groupBy;
		group.addEventListener('change', () => {
			this.state.groupBy = group.value as GroupBy;
			this.refresh();
		});

		const statuses = this.plugin.settings.statuses;
		const sorted = sortNotes(matching, this.state.sort, this.state.desc, statuses);
		const table = el.createEl('table', { cls: 'pg-table' });
		const thead = table.createEl('thead').createEl('tr');
		const cols: [SortKey, string][] = [['status', ''], ['name', 'Note'], ['folder', 'Folder'], ['links', 'Links'], ['modified', 'Modified'], ['created', 'Created']];
		for (const [key, label] of cols) {
			const th = thead.createEl('th', { cls: `pg-col-${key}` });
			th.setText(label || 'Status');
			if (this.state.sort === key) th.createSpan({ cls: 'pg-sort', text: this.state.desc ? ' ↓' : ' ↑' });
			th.addEventListener('click', () => {
				if (this.state.sort === key) this.state.desc = !this.state.desc;
				else {
					this.state.sort = key;
					this.state.desc = key === 'modified' || key === 'created' || key === 'links';
				}
				this.refresh();
				this.app.workspace.requestSaveLayout();
			});
		}
		const tbody = table.createEl('tbody');

		const rows = sorted.slice(0, this.listLimit);
		if (this.state.groupBy === 'none') {
			for (const n of rows) this.renderRow(tbody, n);
		} else {
			const key = (n: GardenNote) => this.state.groupBy === 'status' ? n.status : (n.folder || '/');
			const groups = new Map<string, GardenNote[]>();
			for (const n of rows) {
				const k = key(n);
				if (!groups.has(k)) groups.set(k, []);
				groups.get(k)!.push(n);
			}
			let keys = [...groups.keys()];
			if (this.state.groupBy === 'status') {
				const order = (id: string) => { const i = statuses.findIndex((s) => s.id === id); return i < 0 ? 99 : i; };
				keys.sort((a, b) => order(a) - order(b));
			} else keys = keys.sort((a, b) => a.localeCompare(b));
			for (const k of keys) {
				const tr = tbody.createEl('tr', { cls: 'pg-group-row' });
				const td = tr.createEl('td', { attr: { colspan: String(cols.length) } });
				if (this.state.groupBy === 'status') {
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
		const f = this.state.filter;
		const parts: string[] = [];
		if (f.folder) parts.push(`in ${f.folder}`);
		if (f.tag) parts.push(`tagged #${f.tag}`);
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
