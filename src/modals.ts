// The "change status" picker and the "notes missing a status" review.
import { App, debounce, Modal, setIcon, Setting, SuggestModal, TFile } from 'obsidian';
import type PersonalGardenPlugin from './main';
import type { GardenStatus } from './settings';
import { GardenNote, UNPLANTED } from './model';
import { StatusAction, statusActions, watchedFolderFor } from './status';
import { openNote, relativeTime, statusIcon } from './ui';

/**
 * The one change-status list. Every status in the same order (settings order) with a number key,
 * the current one marked, and the stages the note moves on to tagged (the first of them is
 * preselected, so Enter grows the note).
 */
export class StatusModal extends SuggestModal<StatusAction> {
	private actions: StatusAction[];
	private current: GardenStatus | undefined;

	constructor(app: App, private plugin: PersonalGardenPlugin, private files: TFile[]) {
		super(app);
		const single = files.length === 1;
		this.current = single ? plugin.index.statusOf(files[0]) : undefined;
		this.actions = single
			? statusActions(this.current, plugin.settings.statuses, plugin.index.plantStatusFor(files[0]))
			: statusActions(undefined, plugin.settings.statuses).map((a) => ({ ...a, kind: 'other' as const, hint: undefined }));
		if (!single) this.actions.push({ label: 'Remove garden status', status: null, kind: 'remove' });

		const name = single ? files[0].basename : `${files.length} notes`;
		const now = this.current ? `${this.current.name} ${this.current.emoji}` : single ? 'no status' : 'set all to…';
		this.setPlaceholder(`${name} (${now})`);
		this.setInstructions([
			{ command: '1–9', purpose: 'to pick' },
			{ command: '↑↓ ↵', purpose: 'to choose' },
			{ command: 'type', purpose: 'to filter' },
			{ command: 'esc', purpose: 'to dismiss' },
		]);
		this.modalEl.addClass('pg-status-modal');
		// Number keys pick by position, which never changes. (Status names have no digits, so typing is unaffected.)
		this.actions.slice(0, 9).forEach((a, i) => {
			this.scope.register([], String(i + 1), () => {
				this.choose(a);
				return false;
			});
		});
	}

	onOpen(): void {
		super.onOpen();
		// Preselect the first next stage. "chooser" is internal; without it the first row stays selected.
		const i = this.actions.findIndex((a) => a.kind === 'next');
		const chooser = (this as unknown as { chooser?: { setSelectedItem?: (i: number, e?: unknown) => void } }).chooser;
		if (i > 0) window.setTimeout(() => chooser?.setSelectedItem?.(i, undefined), 0);
	}

	getSuggestions(query: string): StatusAction[] {
		const q = query.toLowerCase().trim();
		if (!q) return this.actions;
		return this.actions.filter((a) =>
			a.label.toLowerCase().includes(q)
			|| (a.status?.verb.toLowerCase().includes(q) ?? false)
			|| (a.hint?.toLowerCase().includes(q) ?? false));
	}

	renderSuggestion(a: StatusAction, el: HTMLElement): void {
		el.addClass('pg-suggestion', `is-${a.kind}`);
		const n = this.actions.indexOf(a) + 1;
		el.createSpan({ cls: 'pg-suggestion-key', text: n <= 9 ? String(n) : '' });
		if (a.status) statusIcon(this.app, el, a.status, 22);
		else setIcon(el.createSpan({ cls: 'pg-icon pg-icon-remove' }), 'eraser');
		const text = el.createDiv({ cls: 'pg-suggestion-text' });
		text.createDiv({ cls: 'pg-suggestion-title', text: a.status ? a.status.name : a.label });
		if (a.status?.description) text.createDiv({ cls: 'pg-muted pg-small', text: a.status.description });
		if (a.kind === 'current') el.createSpan({ cls: 'pg-badge', text: 'current' });
		else if (a.kind === 'next') el.createSpan({ cls: 'pg-badge mod-next', text: a.hint ?? 'next' });
	}

	private choose(a: StatusAction): void {
		this.close();
		this.onChooseSuggestion(a);
	}

	onChooseSuggestion(a: StatusAction): void {
		if (a.kind === 'current') return; // already this status
		void this.plugin.setStatusMany(this.files, a.status);
	}
}

/** Lists notes in watched folders without a status; plant some or all of them at once. */
export class UnplantedModal extends Modal {
	private notes: GardenNote[] = [];
	private selected = new Set<string>();
	private query = '';
	private listEl!: HTMLElement;
	private footerBtn!: HTMLButtonElement;
	private limit = 300;

	constructor(app: App, private plugin: PersonalGardenPlugin) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('pg-unplanted-modal');
		this.setTitle('Notes missing a garden status');
		this.notes = this.plugin.index.unplanted().sort((a, b) => b.ctime - a.ctime);
		const c = this.contentEl;
		const folders = this.plugin.settings.watchedFolders.map((w) => {
			const st = this.plugin.index.statusById(w.status);
			return `${w.folder} → ${st?.name ?? w.status}`;
		});
		c.createEl('p', {
			cls: 'pg-muted',
			text: folders.length
				? `Watched folders: ${folders.join(', ')}. Each note gets its folder's status.`
				: 'No watched folders yet: add some in the plugin settings.',
		});
		if (!this.notes.length) {
			c.createEl('p', { text: 'Every note in your watched folders has a status. 🌱' });
			return;
		}
		const bar = c.createDiv({ cls: 'pg-modal-bar' });
		const show = bar.createEl('button', { text: 'Show in garden' });
		show.setAttribute('aria-label', 'See these notes on the garden page (Unplanted filter)');
		show.addEventListener('click', () => {
			this.close();
			void this.plugin.openGarden({ statuses: [UNPLANTED] }, 'created', true);
		});
		const input = bar.createEl('input', { type: 'search', placeholder: 'Filter…' });
		input.addEventListener('input', debounce(() => {
			this.query = input.value.toLowerCase();
			this.renderList();
		}, 150, true));
		const all = bar.createEl('button', { text: 'Select all shown' });
		all.addEventListener('click', () => {
			for (const n of this.visible()) this.selected.add(n.path);
			this.renderList();
		});
		const none = bar.createEl('button', { text: 'Select none' });
		none.addEventListener('click', () => {
			this.selected.clear();
			this.renderList();
		});
		bar.appendChild(show); // last in the row
		this.listEl = c.createDiv({ cls: 'pg-modal-list' });
		new Setting(c)
			.setDesc('Planting adds the status tag to each note’s frontmatter (this also updates its modified time).')
			.addButton((b) => {
				this.footerBtn = b.buttonEl;
				b.setCta().onClick(() => void this.plantSelected());
			});
		this.renderList();
	}

	private visible(): GardenNote[] {
		const q = this.query.trim();
		if (!q) return this.notes;
		return this.notes.filter((n) => (n.name + ' ' + n.folder).toLowerCase().includes(q));
	}

	private renderList(): void {
		const el = this.listEl;
		el.empty();
		const vis = this.visible();
		el.createDiv({ cls: 'pg-muted pg-small', text: `${vis.length} of ${this.notes.length} notes, ${this.selected.size} selected` });
		for (const n of vis.slice(0, this.limit)) {
			const row = el.createDiv({ cls: 'pg-modal-row' });
			const cb = row.createEl('input', { type: 'checkbox' });
			cb.checked = this.selected.has(n.path);
			cb.addEventListener('change', () => {
				if (cb.checked) this.selected.add(n.path);
				else this.selected.delete(n.path);
				this.updateFooter();
				el.firstElementChild?.setText(`${vis.length} of ${this.notes.length} notes, ${this.selected.size} selected`);
			});
			const rule = watchedFolderFor(n.path, this.plugin.settings.watchedFolders);
			statusIcon(this.app, row, this.plugin.index.statusById(rule?.status ?? ''), 16);
			const a = row.createEl('a', { text: n.name, cls: 'pg-modal-name' });
			a.addEventListener('click', (evt) => {
				void openNote(this.app, n.path, evt);
			});
			row.createSpan({ cls: 'pg-muted pg-small', text: `${n.folder} · created ${relativeTime(n.ctime)}` });
		}
		if (vis.length > this.limit) {
			const more = el.createEl('button', { text: `Show ${Math.min(500, vis.length - this.limit)} more` });
			more.addEventListener('click', () => {
				this.limit += 500;
				this.renderList();
			});
		}
		this.updateFooter();
	}

	private updateFooter(): void {
		if (!this.footerBtn) return;
		const n = this.selected.size;
		this.footerBtn.setText(n ? `Plant ${n} note${n === 1 ? '' : 's'}` : 'Select notes to plant');
		this.footerBtn.disabled = n === 0;
	}

	private async plantSelected(): Promise<void> {
		const files = [...this.selected]
			.map((p) => this.app.vault.getAbstractFileByPath(p))
			.filter((f): f is TFile => f instanceof TFile);
		this.footerBtn.disabled = true;
		let done = 0;
		for (const f of files) {
			if (await this.plugin.index.plantIfMissing(f)) done++;
			if (done % 25 === 0) this.footerBtn.setText(`Planting… ${done}/${files.length}`);
		}
		this.plugin.notify(`Planted ${done} note${done === 1 ? '' : 's'}.`);
		this.close();
	}
}

/** A yes/no question. */
export function confirm(app: App, title: string, body: string, yes: string): Promise<boolean> {
	return new Promise((resolve) => {
		const m = new Modal(app);
		m.setTitle(title);
		m.contentEl.createEl('p', { text: body });
		let answered = false;
		new Setting(m.contentEl)
			.addButton((b) => b.setButtonText('Cancel').onClick(() => { answered = true; resolve(false); m.close(); }))
			.addButton((b) => b.setButtonText(yes).setCta().onClick(() => { answered = true; resolve(true); m.close(); }));
		m.onClose = () => { if (!answered) resolve(false); };
		m.open();
	});
}
