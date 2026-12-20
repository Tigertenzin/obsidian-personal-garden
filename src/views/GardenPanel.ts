// The garden page's floating panel (like the graph view's): collapsible Filters and Display
// sections, each with a reset button, plus reset-all and close buttons at the top.
import { setIcon, Setting, setTooltip } from 'obsidian';
import type PersonalGardenPlugin from '../main';
import type { Arrangement, GroupBy, IconStyle, Tilt } from '../settings';
import { DEFAULT_PAGE_STATE } from '../settings';
import { countByStatus, EMPTY_FILTER, GardenNote, SortKey, UNPLANTED } from '../model';
import { chipList, FolderSuggest, TagSuggest } from '../suggest';
import { statusIcon } from '../ui';

/** What the panel needs from the garden page. */
export interface PanelHost {
	plugin: PersonalGardenPlugin;
	/** Notes the filters apply to (unplanted ones only when included). */
	inScope(): GardenNote[];
	/** Every note in the garden, for the stage counts. */
	allNotes(): GardenNote[];
	/** Something in the page state changed: redraw and remember it. */
	changed(): void;
	/** A global setting changed (icons, shape, ground…): save it, which redraws every garden. */
	settingsChanged(): Promise<void>;
	reshuffle(): void;
	setZoom(z: number): void;
	/** The panel's ✕ (not `close`: that's the view's own close, called when its tab closes). */
	closePanel(): void;
}

interface Preset {
	name: string;
	statuses: string[];
	sort: SortKey;
	desc: boolean;
}

const PRESETS: Preset[] = [
	{ name: 'Needs tending (oldest first)', statuses: ['sapling', 'pruning'], sort: 'modified', desc: false },
	{ name: 'Saplings (oldest first)', statuses: ['sapling'], sort: 'modified', desc: false },
	{ name: 'Lonely saplings (fewest links)', statuses: ['sapling', 'sprout'], sort: 'links', desc: false },
	{ name: 'Unplanted (newest first)', statuses: [UNPLANTED], sort: 'created', desc: true },
	{ name: 'Recently tended', statuses: [], sort: 'modified', desc: true },
];

export class GardenPanel {
	readonly el: HTMLElement;
	private statusRowsEl: HTMLElement | null = null;
	private zoomSlider: HTMLInputElement | null = null;
	private zoomLabel: HTMLElement | null = null;

	constructor(parent: HTMLElement, private host: PanelHost) {
		this.el = parent.createDiv({ cls: 'pg-panel' });
	}

	private get plugin() { return this.host.plugin; }
	private get page() { return this.plugin.settings.page; }
	private get settings() { return this.plugin.settings; }

	/** True while the user is typing or dragging in the panel (then it isn't rebuilt under them). */
	get busy(): boolean {
		return this.el.contains(document.activeElement);
	}

	render(): void {
		const scroll = this.el.scrollTop;
		this.el.empty();
		const top = this.el.createDiv({ cls: 'pg-panel-top' });
		this.iconButton(top, 'rotate-ccw', 'Reset filters and display to the defaults', () => void this.resetAll());
		top.createDiv({ cls: 'pg-spacer' });
		this.iconButton(top, 'x', 'Close', () => this.host.closePanel());

		this.section('filters', 'Filters', () => this.resetFilters(), (body) => this.renderFilters(body));
		this.section('display', 'Display', () => void this.resetDisplay(), (body) => this.renderDisplay(body));
		this.el.scrollTop = scroll;
	}

	/** Updates the parts that change without the user touching the panel (counts, zoom). */
	update(): void {
		if (this.statusRowsEl) this.renderStatusRows(this.statusRowsEl);
		this.syncZoom();
	}

	syncZoom(): void {
		if (this.zoomSlider) this.zoomSlider.value = String(this.page.zoom);
		this.zoomLabel?.setText(`${Math.round(this.page.zoom * 100)}%`);
	}

	private iconButton(parent: HTMLElement, icon: string, tip: string, onClick: () => void, cls = ''): HTMLElement {
		const b = parent.createDiv({ cls: 'clickable-icon pg-panel-btn ' + cls });
		setIcon(b, icon);
		setTooltip(b, tip);
		b.addEventListener('click', (evt) => {
			evt.stopPropagation();
			onClick();
		});
		return b;
	}

	private section(key: 'filters' | 'display', title: string, reset: () => void, body: (el: HTMLElement) => void): void {
		const open = this.page.sections[key];
		const sec = this.el.createDiv({ cls: 'pg-panel-section' + (open ? '' : ' is-collapsed') });
		const head = sec.createDiv({ cls: 'pg-panel-head' });
		const chevron = head.createDiv({ cls: 'pg-panel-chevron' });
		setIcon(chevron, 'chevron-down');
		head.createDiv({ cls: 'pg-panel-title', text: title });
		this.iconButton(head, 'rotate-ccw', `Reset ${title.toLowerCase()}`, () => {
			reset();
			this.render();
		}, 'pg-panel-reset');
		head.addEventListener('click', () => {
			this.page.sections[key] = !this.page.sections[key];
			sec.toggleClass('is-collapsed', !this.page.sections[key]);
			this.host.changed();
		});
		if (open) body(sec.createDiv({ cls: 'pg-panel-body' }));
		else {
			// Built on first expand.
			head.addEventListener('click', () => {
				if (!sec.querySelector('.pg-panel-body')) body(sec.createDiv({ cls: 'pg-panel-body' }));
			}, { once: true });
		}
	}

	// ---- Filters ------------------------------------------------------------------------------

	private renderFilters(el: HTMLElement): void {
		const f = this.page.filter;
		const search = el.createDiv({ cls: 'pg-panel-search' });
		setIcon(search.createSpan({ cls: 'pg-search-icon' }), 'search');
		const input = search.createEl('input', { type: 'search', placeholder: 'Name, folder or #tag…', value: f.query });
		let timer = 0;
		input.addEventListener('input', () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				f.query = input.value;
				this.host.changed();
			}, 200);
		});

		this.label(el, 'Growth stages', 'None selected = all. Click to select; select several to combine.');
		this.statusRowsEl = el.createDiv({ cls: 'pg-stage-rows' });
		this.renderStatusRows(this.statusRowsEl);

		new Setting(el).setName('Include unplanted notes')
			.setDesc('Notes in watched folders without a status, as soil.')
			.addToggle((t) => t.setValue(this.settings.showUnplanted).onChange(async (v) => {
				this.settings.showUnplanted = v;
				await this.host.settingsChanged();
			}));

		this.label(el, 'Folders', 'Notes in any of these folders (and their subfolders).');
		const fIn = el.createEl('input', { type: 'search', cls: 'pg-panel-input', placeholder: 'Add a folder…' });
		const fChips = el.createDiv({ cls: 'pg-chips is-compact' });
		chipList({
			input: fIn, chips: fChips,
			values: () => f.folders,
			set: (v) => { f.folders = v; this.host.changed(); },
			normalize: (v) => v.trim().replace(/^\/+|\/+$/g, ''),
			label: (v) => v,
			suggest: (i, pick, skip) => new FolderSuggest(this.plugin.app, i, pick, skip, () => this.folderCounts(), true),
		});

		this.label(el, 'Tags', 'Notes with any of these tags (and tags nested under them).');
		const tIn = el.createEl('input', { type: 'search', cls: 'pg-panel-input', placeholder: 'Add a tag…' });
		const tChips = el.createDiv({ cls: 'pg-chips is-compact' });
		chipList({
			input: tIn, chips: tChips,
			values: () => f.tags,
			set: (v) => { f.tags = v; this.host.changed(); },
			normalize: (v) => v.trim().replace(/^#/, ''),
			label: (v) => '#' + v,
			suggest: (i, pick, skip) => new TagSuggest(this.plugin.app, i, pick, skip, () => this.tagCounts()),
		});

		new Setting(el).setName('Hide notes that don’t match').setDesc('Instead of dimming them.')
			.addToggle((t) => t.setValue(this.page.hideOthers).onChange((v) => {
				this.page.hideOthers = v;
				this.host.changed();
			}));

		new Setting(el).setName('Quick filters').addDropdown((d) => {
			d.addOption('', 'Choose…');
			PRESETS.forEach((p, i) => d.addOption(String(i), p.name));
			d.onChange((v) => {
				const p = PRESETS[Number(v)];
				if (!p) return;
				this.page.filter = { ...EMPTY_FILTER, statuses: [...p.statuses], folders: [], tags: [] };
				this.page.sort = p.sort;
				this.page.desc = p.desc;
				this.host.changed();
				this.render();
			});
		});

		this.label(el, 'Sorting');
		new Setting(el).setName('Arrange the garden').addDropdown((d) => d
			.addOptions({ random: 'Scattered', status: 'By status', folder: 'By folder', modified: 'By last modified', created: 'By created' })
			.setValue(this.settings.arrangement)
			.onChange(async (v) => {
				this.settings.arrangement = v as Arrangement;
				await this.host.settingsChanged();
			}));
		new Setting(el).setName('Sort the list')
			.addDropdown((d) => d
				.addOptions({ status: 'Status', name: 'Name', folder: 'Folder', links: 'Links', modified: 'Modified', created: 'Created' })
				.setValue(this.page.sort)
				.onChange((v) => { this.page.sort = v as SortKey; this.host.changed(); }))
			.addExtraButton((b) => b.setIcon(this.page.desc ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide')
				.setTooltip(this.page.desc ? 'Descending: click for ascending' : 'Ascending: click for descending')
				.onClick(() => {
					this.page.desc = !this.page.desc;
					this.host.changed();
					this.render();
				}));
		new Setting(el).setName('Group the list').addDropdown((d) => d
			.addOptions({ none: 'No grouping', status: 'By status', folder: 'By folder' })
			.setValue(this.page.groupBy)
			.onChange((v) => { this.page.groupBy = v as GroupBy; this.host.changed(); }));
	}

	private label(el: HTMLElement, text: string, help?: string): void {
		const l = el.createDiv({ cls: 'pg-panel-label', text });
		if (help) setTooltip(l, help);
	}

	private renderStatusRows(el: HTMLElement): void {
		el.empty();
		const f = this.page.filter;
		const counts = countByStatus(this.host.allNotes());
		const rows: { id: string; name: string }[] = this.settings.statuses.map((s) => ({ id: s.id, name: s.name }));
		if (counts.get(UNPLANTED)) rows.push({ id: UNPLANTED, name: 'Unplanted' });
		for (const r of rows) {
			const on = f.statuses.includes(r.id);
			const row = el.createDiv({ cls: 'pg-stage-row' + (on ? ' is-on' : '') + (f.statuses.length && !on ? ' is-off' : '') });
			const box = row.createDiv({ cls: 'pg-stage-check' });
			if (on) setIcon(box, 'check');
			statusIcon(this.plugin.app, row, r.id === UNPLANTED ? UNPLANTED : this.plugin.index.statusById(r.id), 16);
			row.createSpan({ cls: 'pg-stage-name', text: r.name });
			row.createSpan({ cls: 'pg-stage-count', text: String(counts.get(r.id) ?? 0) });
			row.addEventListener('click', () => {
				f.statuses = on ? f.statuses.filter((x) => x !== r.id) : [...f.statuses, r.id];
				this.host.changed();
			});
		}
	}

	/** Folders that hold garden notes (with every parent folder), with how many notes each holds. */
	private folderCounts(): [string, number][] {
		const counts = new Map<string, number>();
		for (const n of this.host.inScope()) {
			const parts = n.folder ? n.folder.split('/') : [];
			for (let i = 1; i <= parts.length; i++) {
				const p = parts.slice(0, i).join('/');
				counts.set(p, (counts.get(p) ?? 0) + 1);
			}
		}
		return [...counts.entries()];
	}

	/** Tags used by garden notes (status tags left out), with how many notes use each. */
	private tagCounts(): [string, number][] {
		const statusTags = new Set(this.settings.statuses.map((s) => s.tag.toLowerCase()));
		const counts = new Map<string, number>();
		for (const n of this.host.inScope()) {
			for (const t of n.tags) {
				if (statusTags.has(t.toLowerCase())) continue;
				counts.set(t, (counts.get(t) ?? 0) + 1);
			}
		}
		return [...counts.entries()].sort((a, b) => b[1] - a[1]);
	}

	// ---- Display ------------------------------------------------------------------------------

	private renderDisplay(el: HTMLElement): void {
		const s = this.settings;
		new Setting(el).setName('Icons').addDropdown((d) => d
			.addOptions({ images: 'My images', lineArt: 'Line art', emoji: 'Emoji' })
			.setValue(s.iconStyle)
			.onChange(async (v) => { s.iconStyle = v as IconStyle; await this.host.settingsChanged(); }));
		new Setting(el).setName('Shape').addDropdown((d) => d
			.addOptions({ isometric: 'Isometric', flat: 'Diamond', square: 'Square' })
			.setValue(s.tilt)
			.onChange(async (v) => { s.tilt = v as Tilt; await this.host.settingsChanged(); }));
		new Setting(el).setName('Spacing')
			.addSlider((sl) => sl.setLimits(0.6, 2, 0.05).setValue(s.spacing).setDynamicTooltip()
				.onChange(async (v) => { s.spacing = v; await this.host.settingsChanged(); }));
		const zoom = new Setting(el).setName('Zoom').setClass('pg-zoom-setting');
		zoom.addSlider((sl) => {
			sl.setLimits(0.25, 4, 0.05).setValue(this.page.zoom)
				.onChange((v) => this.host.setZoom(v));
			this.zoomSlider = sl.sliderEl;
		});
		this.zoomLabel = zoom.controlEl.createSpan({ cls: 'pg-zoom-label' });
		zoom.addExtraButton((b) => b.setIcon('maximize').setTooltip('Fit the garden (100%)').onClick(() => this.host.setZoom(1)));
		this.syncZoom();
		new Setting(el).setName('Grass ground')
			.addToggle((t) => t.setValue(s.showGround).onChange(async (v) => { s.showGround = v; await this.host.settingsChanged(); }));
		new Setting(el).setName('Reshuffle the scattered garden')
			.addExtraButton((b) => b.setIcon('shuffle').setTooltip('Reshuffle').onClick(() => this.host.reshuffle()));
	}

	// ---- Resets -------------------------------------------------------------------------------

	private resetFilters(): void {
		const d = DEFAULT_PAGE_STATE;
		this.page.filter = { ...EMPTY_FILTER, statuses: [], folders: [], tags: [] };
		this.page.hideOthers = d.hideOthers;
		this.page.sort = d.sort;
		this.page.desc = d.desc;
		this.page.groupBy = d.groupBy;
		this.settings.arrangement = 'random';
		this.settings.showUnplanted = false;
		void this.host.settingsChanged();
		this.host.changed();
	}

	private async resetDisplay(): Promise<void> {
		const s = this.settings;
		s.iconStyle = 'images';
		s.tilt = 'isometric';
		s.spacing = 1;
		s.showGround = false;
		this.page.zoom = 1;
		await this.host.settingsChanged();
		this.host.changed();
	}

	private async resetAll(): Promise<void> {
		this.resetFilters();
		await this.resetDisplay();
		this.render();
	}
}
