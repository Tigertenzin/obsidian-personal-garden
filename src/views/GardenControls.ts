// The garden page's controls: a Display row above the garden, and Filter and Sort rows between
// the garden and the list they act on. The status buttons with their counts sit above them all
// (see GardenView.renderLegend).
import {
	DropdownComponent, ExtraButtonComponent, setIcon, setTooltip, SliderComponent, ToggleComponent,
} from 'obsidian';
import type PersonalGardenPlugin from '../main';
import type { Arrangement, GroupBy, IconStyle, Tilt } from '../settings';
import { DEFAULT_PAGE_STATE } from '../settings';
import { EMPTY_FILTER, GardenNote, SortKey, UNPLANTED } from '../model';
import { chipList, FolderSuggest, TagSuggest } from '../suggest';

/** What the controls need from the garden page. */
export interface ControlsHost {
	plugin: PersonalGardenPlugin;
	/** Notes the filters apply to (unplanted ones only when included). */
	inScope(): GardenNote[];
	/** Something in the page state changed: redraw and remember it. */
	changed(): void;
	/** A global setting changed (icons, shape, ground…): save it, which redraws every garden. */
	settingsChanged(): Promise<void>;
	reshuffle(): void;
	setZoom(z: number): void;
}

type FoldKey = 'display' | 'filter' | 'sort';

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

export class GardenControls {
	/** Filter and Sort rows, under the garden. */
	readonly el: HTMLElement;
	/** The Display row, above the garden. */
	readonly displayEl: HTMLElement;
	private zoomSlider: SliderComponent | null = null;
	private zoomLabel: HTMLElement | null = null;

	constructor(displayEl: HTMLElement, el: HTMLElement, private host: ControlsHost) {
		this.displayEl = displayEl;
		this.displayEl.addClass('pg-controls', 'pg-controls-display');
		this.el = el;
		this.el.addClass('pg-controls');
	}

	private get plugin() { return this.host.plugin; }
	private get page() { return this.plugin.settings.page; }
	private get settings() { return this.plugin.settings; }

	/** True while the user is typing or dragging in the controls (then they aren't rebuilt under them). */
	get busy(): boolean {
		return this.el.contains(document.activeElement) || this.displayEl.contains(document.activeElement);
	}

	render(): void {
		this.el.empty();
		this.displayEl.empty();
		this.renderFilterRow();
		this.renderListRow();
		this.renderDisplayRow();
	}

	syncZoom(): void {
		// Straight on the element: the component's setValue fires onChange, which would set the zoom again.
		if (this.zoomSlider) this.zoomSlider.sliderEl.value = String(this.page.zoom);
		this.zoomLabel?.setText(`${Math.round(this.page.zoom * 100)}%`);
		// Folded, the Display row's summary shows the zoom.
		this.displayEl.querySelector('.pg-ctl-summary')?.setText(this.displaySummary());
	}

	// ---- building blocks ----------------------------------------------------------------------

	/**
	 * A foldable row: chevron and label (click to fold or unfold, remembered), reset button, and the
	 * controls. Folded, it shows a short summary of its settings instead, and `body` is null.
	 */
	private row(key: FoldKey, label: string, summary: string, reset: () => void, resetTip: string, parent = this.el): HTMLElement | null {
		const open = this.page.open[key];
		const row = parent.createDiv({ cls: 'pg-ctl-row' + (open ? '' : ' is-collapsed') });
		const head = row.createDiv({ cls: 'pg-ctl-label is-clickable' });
		setIcon(head.createSpan({ cls: 'pg-ctl-chevron' }), 'chevron-down');
		head.createSpan({ cls: 'pg-ctl-name', text: label });
		setTooltip(head, open ? `Hide ${label.toLowerCase()} options` : `Show ${label.toLowerCase()} options`);
		const toggle = () => {
			this.page.open[key] = !this.page.open[key];
			this.host.changed();
		};
		head.addEventListener('click', toggle);
		this.resetButton(head, resetTip, reset);
		if (!open) {
			const sum = row.createDiv({ cls: 'pg-ctl-summary', text: summary });
			sum.addEventListener('click', toggle);
			return null;
		}
		return row.createDiv({ cls: 'pg-ctl-body' });
	}

	/** A small labelled control: "Sort [dropdown]". */
	private field(parent: HTMLElement, label: string, tip?: string): HTMLElement {
		const f = parent.createDiv({ cls: 'pg-ctl-field' });
		if (label) f.createSpan({ cls: 'pg-ctl-field-name', text: label });
		if (tip) setTooltip(f, tip);
		return f;
	}

	private resetButton(parent: HTMLElement, tip: string, onClick: () => void): void {
		const b = parent.createDiv({ cls: 'clickable-icon pg-ctl-reset' });
		setIcon(b, 'rotate-ccw');
		setTooltip(b, tip);
		b.addEventListener('click', (evt) => {
			evt.stopPropagation();
			onClick();
			this.render();
		});
	}

	// ---- Filter -------------------------------------------------------------------------------

	private renderFilterRow(): void {
		const f = this.page.filter;
		const body = this.row('filter', 'Filter', this.filterSummary(), () => this.resetFilters(), 'Reset the filter (status buttons too)');
		if (!body) return;

		const search = body.createDiv({ cls: 'pg-ctl-search' });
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

		const folders = this.field(body, '', 'Notes in any of these folders (and their subfolders)');
		folders.addClass('pg-ctl-picker');
		const fIn = folders.createEl('input', { type: 'search', placeholder: '+ Folder' });
		const fChips = folders.createDiv({ cls: 'pg-chips is-compact' });
		chipList({
			input: fIn, chips: fChips,
			values: () => f.folders,
			set: (v) => { f.folders = v; this.host.changed(); },
			normalize: (v) => v.trim().replace(/^\/+|\/+$/g, ''),
			label: (v) => v,
			suggest: (i, pick, skip) => new FolderSuggest(this.plugin.app, i, pick, skip, () => this.folderCounts(), true),
		});

		const tags = this.field(body, '', 'Notes with any of these tags (and tags nested under them)');
		tags.addClass('pg-ctl-picker');
		const tIn = tags.createEl('input', { type: 'search', placeholder: '+ Tag' });
		const tChips = tags.createDiv({ cls: 'pg-chips is-compact' });
		chipList({
			input: tIn, chips: tChips,
			values: () => f.tags,
			set: (v) => { f.tags = v; this.host.changed(); },
			normalize: (v) => v.trim().replace(/^#/, ''),
			label: (v) => '#' + v,
			suggest: (i, pick, skip) => new TagSuggest(this.plugin.app, i, pick, skip, () => this.tagCounts()),
		});

		new DropdownComponent(this.field(body, ''))
			.addOption('', 'Quick filters…')
			.addOptions(Object.fromEntries(PRESETS.map((p, i) => [String(i), p.name])))
			.onChange((v) => {
				const p = PRESETS[Number(v)];
				if (!p) return;
				this.page.filter = { ...EMPTY_FILTER, statuses: [...p.statuses], folders: [], tags: [] };
				this.page.sort = p.sort;
				this.page.desc = p.desc;
				this.host.changed();
				this.render();
			});

		const unplanted = this.field(body, 'Unplanted', 'Include notes in watched folders without a status, as soil');
		new ToggleComponent(unplanted).setValue(this.settings.showUnplanted).onChange(async (v) => {
			this.settings.showUnplanted = v;
			await this.host.settingsChanged();
		});
		const hide = this.field(body, 'Hide others', 'Hide notes that don’t match, instead of dimming them');
		new ToggleComponent(hide).setValue(this.page.hideOthers).onChange((v) => {
			this.page.hideOthers = v;
			this.host.changed();
		});
	}

	// ---- Sort ---------------------------------------------------------------------------------

	private renderListRow(): void {
		const body = this.row('sort', 'Sort', this.sortSummary(), () => this.resetOrder(), 'Reset sorting, grouping and arranging');
		if (!body) return;

		const sort = this.field(body, 'Sort list');
		new DropdownComponent(sort)
			.addOptions({ status: 'Status', name: 'Name', folder: 'Folder', links: 'Links', modified: 'Modified', created: 'Created' })
			.setValue(this.page.sort)
			.onChange((v) => { this.page.sort = v as SortKey; this.host.changed(); });
		new ExtraButtonComponent(sort)
			.setIcon(this.page.desc ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide')
			.setTooltip(this.page.desc ? 'Descending: click for ascending' : 'Ascending: click for descending')
			.onClick(() => {
				this.page.desc = !this.page.desc;
				this.host.changed();
				this.render();
			});
		new DropdownComponent(this.field(body, 'Group list'))
			.addOptions({ none: 'None', status: 'By status', folder: 'By folder' })
			.setValue(this.page.groupBy)
			.onChange((v) => { this.page.groupBy = v as GroupBy; this.host.changed(); });
		new DropdownComponent(this.field(body, 'Arrange garden'))
			.addOptions({ random: 'Scattered', status: 'By status', folder: 'By folder', modified: 'By last modified', created: 'By created' })
			.setValue(this.settings.arrangement)
			.onChange(async (v) => {
				this.settings.arrangement = v as Arrangement;
				await this.host.settingsChanged();
			});
		new ExtraButtonComponent(this.field(body, ''))
			.setIcon('shuffle')
			.setTooltip('Reshuffle the scattered garden')
			.onClick(() => this.host.reshuffle());
	}

	// ---- Display ------------------------------------------------------------------------------

	private renderDisplayRow(): void {
		this.zoomSlider = null;
		this.zoomLabel = null;
		const body = this.row('display', 'Display', this.displaySummary(), () => void this.resetDisplay(), 'Reset display', this.displayEl);
		if (!body) return;
		const s = this.settings;
		new DropdownComponent(this.field(body, 'Icons'))
			.addOptions({ images: 'My images', lineArt: 'Line art', emoji: 'Emoji' })
			.setValue(s.iconStyle)
			.onChange(async (v) => { s.iconStyle = v as IconStyle; await this.host.settingsChanged(); });
		new DropdownComponent(this.field(body, 'Shape'))
			.addOptions({ isometric: 'Isometric', flat: 'Diamond', square: 'Square' })
			.setValue(s.tilt)
			.onChange(async (v) => { s.tilt = v as Tilt; await this.host.settingsChanged(); });
		new SliderComponent(this.field(body, 'Spacing'))
			.setLimits(0.6, 2, 0.05).setValue(s.spacing).setDynamicTooltip()
			.onChange(async (v) => { s.spacing = v; await this.host.settingsChanged(); });
		const zoom = this.field(body, 'Zoom');
		this.zoomSlider = new SliderComponent(zoom)
			.setLimits(0.25, 4, 0.05).setValue(this.page.zoom)
			.onChange((v) => this.host.setZoom(v));
		this.zoomLabel = zoom.createSpan({ cls: 'pg-zoom-label' });
		new ExtraButtonComponent(zoom).setIcon('maximize').setTooltip('Fit the garden (100%)').onClick(() => this.host.setZoom(1));
		this.syncZoom();
		new ToggleComponent(this.field(body, 'Grass'))
			.setValue(s.showGround)
			.onChange(async (v) => { s.showGround = v; await this.host.settingsChanged(); });
	}

	// ---- summaries, shown when a row is folded --------------------------------------------------

	private filterSummary(): string {
		const f = this.page.filter;
		const parts: string[] = [];
		if (f.query.trim()) parts.push(`“${f.query.trim()}”`);
		if (f.folders.length) parts.push(f.folders.length === 1 ? f.folders[0] : `${f.folders.length} folders`);
		if (f.tags.length) parts.push(f.tags.length === 1 ? '#' + f.tags[0] : `${f.tags.length} tags`);
		if (this.settings.showUnplanted) parts.push('with unplanted');
		if (this.page.hideOthers) parts.push('others hidden');
		return parts.length ? parts.join(' · ') : 'None';
	}

	private sortSummary(): string {
		const names: Record<string, string> = { status: 'Status', name: 'Name', folder: 'Folder', links: 'Links', modified: 'Modified', created: 'Created' };
		const parts = [`${names[this.page.sort] ?? this.page.sort} ${this.page.desc ? '↓' : '↑'}`];
		if (this.page.groupBy !== 'none') parts.push(`grouped by ${this.page.groupBy}`);
		const arr: Record<string, string> = { random: 'scattered', status: 'garden by status', folder: 'garden by folder', modified: 'garden by modified', created: 'garden by created' };
		parts.push(arr[this.settings.arrangement] ?? this.settings.arrangement);
		return parts.join(' · ');
	}

	private displaySummary(): string {
		const icons: Record<string, string> = { images: 'My images', lineArt: 'Line art', emoji: 'Emoji' };
		const shapes: Record<string, string> = { isometric: 'Isometric', flat: 'Diamond', square: 'Square' };
		return [icons[this.settings.iconStyle], shapes[this.settings.tilt], `${Math.round(this.page.zoom * 100)}%`].join(' · ');
	}

	// ---- suggestions --------------------------------------------------------------------------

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

	// ---- resets -------------------------------------------------------------------------------

	private resetFilters(): void {
		this.page.filter = { ...EMPTY_FILTER, statuses: [], folders: [], tags: [] };
		this.page.hideOthers = DEFAULT_PAGE_STATE.hideOthers;
		this.settings.showUnplanted = false;
		void this.host.settingsChanged();
		this.host.changed();
	}

	private resetOrder(): void {
		const d = DEFAULT_PAGE_STATE;
		this.page.sort = d.sort;
		this.page.desc = d.desc;
		this.page.groupBy = d.groupBy;
		this.settings.arrangement = 'random';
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
}
