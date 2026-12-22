// The sidebar: the current note's status with quick actions, and a short list of notes to tend.
import { debounce, ItemView, Menu, setIcon, setTooltip, TFile, WorkspaceLeaf } from 'obsidian';
import type PersonalGardenPlugin from '../main';
import { countByStatus, GardenNote, hash, UNPLANTED } from '../model';
import { statusActions } from '../status';
import { addStatusItems, openNote, relativeTime, statusIcon } from '../ui';

export const SIDEBAR_VIEW = 'personal-garden-sidebar';

/** How the "to tend" list picks its notes. */
type TendMode = 'oldest' | 'recent' | 'random';
const TEND_MODES: { id: TendMode; icon: string; label: string; tip: string }[] = [
	{ id: 'oldest', icon: 'hourglass', label: 'oldest', tip: 'Oldest: longest untouched first' },
	{ id: 'recent', icon: 'clock', label: 'recent', tip: 'Recent: most recently modified first' },
	{ id: 'random', icon: 'shuffle', label: 'random', tip: 'Random: a random handful (click again for another)' },
];
/** localStorage key (per vault, per device) for the sidebar's own choices. */
const SIDEBAR_STATE_KEY = 'personal-garden-sidebar';
/** Stages the "to tend" list can include (the default statuses' ids); sapling and pruning to start with. */
const TEND_STAGES = ['sapling', 'sprout', 'pruning'];
const DEFAULT_TEND_STAGES = ['sapling', 'pruning'];

export class GardenSidebarView extends ItemView {
	private tendMode: TendMode = 'oldest';
	private tendStages: string[] = [...DEFAULT_TEND_STAGES];
	/** How many of the list are shown: the setting's count, plus that many more per "Show more". */
	private tendShown = 0;
	private shuffleSeed = 1;
	private readonly refreshSoon = debounce(() => this.refresh(), 150, true);

	constructor(leaf: WorkspaceLeaf, private plugin: PersonalGardenPlugin) {
		super(leaf);
	}

	getViewType(): string { return SIDEBAR_VIEW; }
	getDisplayText(): string { return 'Garden'; }
	getIcon(): string { return 'sprout'; }

	async onOpen(): Promise<void> {
		this.contentEl.addClass('pg-sidebar');
		const saved = this.app.loadLocalStorage(SIDEBAR_STATE_KEY) as { tend?: TendMode; stages?: string[] } | null;
		if (saved?.tend && TEND_MODES.some((m) => m.id === saved.tend)) this.tendMode = saved.tend;
		const stages = (saved?.stages ?? []).filter((id) => TEND_STAGES.includes(id));
		if (stages.length) this.tendStages = stages;
		this.newShuffle();
		this.registerEvent(this.plugin.index.on('changed', () => this.refreshSoon()));
		// The current note follows the focused tab of the main area: a note opened in it, or
		// another tab (a note or not) focused.
		this.registerEvent(this.app.workspace.on('file-open', () => this.refreshSoon()));
		this.registerEvent(this.app.workspace.on('active-leaf-change', () => this.refreshSoon()));
		this.registerEvent(this.app.metadataCache.on('changed', (f) => {
			if (f === this.plugin.currentNote().file) this.refreshSoon();
		}));
		this.refresh();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	refresh(): void {
		const el = this.contentEl;
		el.empty();
		this.renderCurrent(el.createDiv({ cls: 'pg-side-section pg-current' }));
		this.renderGarden(el.createDiv({ cls: 'pg-side-section' }));
		this.renderTend(el.createDiv({ cls: 'pg-side-section' }));
	}

	private renderCurrent(el: HTMLElement): void {
		const { file, page } = this.plugin.currentNote();
		if (!file) {
			el.createDiv({ cls: 'pg-muted', text: page ? `${page} isn't a note, so it has no growth stage.` : 'Open a note to see its growth stage.' });
			return;
		}
		const index = this.plugin.index;
		const status = index.statusOf(file);
		const excluded = index.isExcluded(file);
		const top = el.createDiv({ cls: 'pg-current-top' });
		const iconBox = top.createDiv({ cls: 'pg-current-icon' });
		statusIcon(this.app, iconBox, status ?? UNPLANTED, 40, '', true);
		const text = top.createDiv({ cls: 'pg-current-text' });
		text.createDiv({ cls: 'pg-current-name', text: file.basename });
		text.createDiv({ cls: 'pg-current-status', text: status ? `${status.name} ${status.emoji}` : 'No garden status' });
		if (status?.description) text.createDiv({ cls: 'pg-muted pg-small', text: status.description });
		if (excluded) text.createDiv({ cls: 'pg-muted pg-small', text: 'Left out of the garden (excluded folder or tag).' });

		// The next stages as big buttons, then every status as a small icon button, always in the
		// same order (the change-status list's order), with the current one highlighted.
		const list = statusActions(status, this.plugin.settings.statuses, index.plantStatusFor(file));
		const next = list.filter((a) => a.kind === 'next');
		if (next.length) {
			const row = el.createDiv({ cls: 'pg-actions' });
			for (const a of next) {
				const b = row.createEl('button', { cls: 'pg-action mod-cta' });
				if (a.status) statusIcon(this.app, b, a.status, 18, '', true);
				b.createSpan({ text: `${a.hint} → ${a.status?.name}` });
				b.addEventListener('click', () => this.plugin.setStatusMany([file], a.status));
			}
		}
		const strip = el.createDiv({ cls: 'pg-status-strip' });
		list.forEach((a, i) => {
			const b = strip.createEl('button', { cls: `pg-strip-btn is-${a.kind}` });
			if (a.status) statusIcon(this.app, b, a.status, 24, '', true);
			else setIcon(b, 'eraser');
			const tip = a.kind === 'current' ? `${a.label} (current)` : a.kind === 'next' ? `${a.hint} → ${a.label}` : a.label;
			setTooltip(b, `${i + 1}. ${tip}`);
			if (a.kind === 'current') b.disabled = true;
			else b.addEventListener('click', () => this.plugin.setStatusMany([file], a.status));
		});
	}

	/** A button to the garden page, and a nudge about notes in watched folders without a status. */
	private renderGarden(el: HTMLElement): void {
		const open = el.createEl('button', { cls: 'pg-open-garden' });
		setIcon(open.createSpan({ cls: 'pg-open-garden-icon' }), 'flower-2');
		open.createSpan({ text: 'Open the garden' });
		open.addEventListener('click', () => void this.plugin.openGarden());
		const unplanted = countByStatus(this.plugin.index.notes()).get(UNPLANTED) ?? 0;
		if (unplanted) {
			const warn = el.createDiv({ cls: 'pg-unplanted-callout' });
			statusIcon(this.app, warn, UNPLANTED, 16);
			warn.createSpan({ text: `${unplanted} note${unplanted === 1 ? '' : 's'} in watched folders without a status` });
			const b = warn.createEl('button', { text: 'Review' });
			b.addEventListener('click', () => this.plugin.openUnplantedModal());
		}
	}

	private renderTend(el: HTMLElement): void {
		const head = el.createDiv({ cls: 'pg-side-head' });
		const mode = TEND_MODES.find((m) => m.id === this.tendMode) ?? TEND_MODES[0];
		head.createSpan({ text: `To tend (${mode.label})` });
		const btns = head.createDiv({ cls: 'pg-side-head-btns' });
		for (const m of TEND_MODES) {
			const b = btns.createEl('button', { cls: 'clickable-icon pg-tend-mode' + (m.id === this.tendMode ? ' is-active' : '') });
			setIcon(b, m.icon);
			setTooltip(b, m.tip);
			b.addEventListener('click', () => {
				// Random always deals a new handful, also when it's already showing.
				if (m.id === 'random') this.newShuffle();
				if (m.id !== this.tendMode) {
					this.tendMode = m.id;
					this.saveState();
				}
				this.tendShown = 0;
				this.refresh();
			});
		}
		btns.createDiv({ cls: 'pg-side-head-sep' });
		const all = btns.createEl('button', { cls: 'clickable-icon' });
		setIcon(all, 'list');
		setTooltip(all, 'Show them all in the garden');
		// Random has no order of its own in the garden's list: oldest first there.
		all.addEventListener('click', () => void this.plugin.openGarden({ statuses: [...this.tendStages] }, 'modified', this.tendMode === 'recent'));

		// Which stages: icon toggles (at least one stays on), and how many notes that makes.
		const candidates = this.tendCandidates();
		const bar = el.createDiv({ cls: 'pg-tend-stages' });
		for (const id of TEND_STAGES) {
			const st = this.plugin.index.statusById(id);
			if (!st) continue;
			const on = this.tendStages.includes(id);
			const b = bar.createEl('button', { cls: 'clickable-icon pg-tend-stage' + (on ? ' is-active' : '') });
			statusIcon(this.app, b, st, 18, '', true);
			setTooltip(b, `${st.name}: ${on ? 'included (click to leave out)' : 'click to include'}`);
			b.addEventListener('click', () => {
				if (on && this.tendStages.length === 1) return;
				this.tendStages = on ? this.tendStages.filter((x) => x !== id) : TEND_STAGES.filter((x) => x === id || this.tendStages.includes(x));
				this.tendShown = 0;
				this.saveState();
				this.refresh();
			});
		}
		bar.createSpan({ cls: 'pg-muted pg-small pg-tend-total', text: `${candidates.length} note${candidates.length === 1 ? '' : 's'}` });

		const page = Math.max(1, this.plugin.settings.sidebarTendCount);
		if (this.tendShown < page) this.tendShown = page;
		const notes = this.tendList(candidates).slice(0, this.tendShown);
		if (!notes.length) {
			el.createDiv({ cls: 'pg-muted', text: 'Nothing to tend in these stages.' });
			return;
		}
		const ul = el.createDiv({ cls: 'pg-tend-list' });
		for (const n of notes) {
			const row = ul.createDiv({ cls: 'pg-tend-row' });
			statusIcon(this.app, row, this.plugin.index.statusById(n.status), 16);
			const a = row.createEl('a', { cls: 'pg-tend-name', text: n.name });
			row.createSpan({ cls: 'pg-muted pg-small', text: relativeTime(n.mtime) });
			setTooltip(row, `${n.folder || '/'} · modified ${new Date(n.mtime).toLocaleDateString()}`);
			a.addEventListener('click', (evt) => void openNote(this.app, n.path, evt));
			row.addEventListener('contextmenu', (evt) => {
				const f = this.app.vault.getAbstractFileByPath(n.path);
				if (!(f instanceof TFile)) return;
				const menu = new Menu();
				addStatusItems(menu, this.plugin, [f]);
				menu.showAtMouseEvent(evt);
			});
		}
		const left = candidates.length - notes.length;
		if (left > 0) {
			const more = el.createEl('button', { cls: 'pg-tend-more', text: `Show ${Math.min(page, left)} more` });
			more.addEventListener('click', () => {
				this.tendShown += page;
				this.refresh();
			});
		}
	}

	private saveState(): void {
		this.app.saveLocalStorage(SIDEBAR_STATE_KEY, { tend: this.tendMode, stages: this.tendStages });
	}

	private newShuffle(): void {
		this.shuffleSeed = Math.floor(Math.random() * 1e9) + 1;
	}

	/** Notes in the chosen stages. */
	private tendCandidates(): GardenNote[] {
		const stages = new Set(this.tendStages);
		return this.plugin.index.notes().filter((x) => stages.has(x.status));
	}

	/** In order: the longest untouched, the most recently modified, or shuffled. */
	private tendList(candidates: GardenNote[]): GardenNote[] {
		if (this.tendMode === 'random') {
			const seed = this.shuffleSeed;
			return [...candidates].sort((a, b) => hash(a.path + seed) - hash(b.path + seed));
		}
		const dir = this.tendMode === 'recent' ? -1 : 1;
		return [...candidates].sort((a, b) => dir * (a.mtime - b.mtime));
	}
}
