// The "change status" picker and the "notes missing a status" review.
import { App, debounce, Modal, setIcon, Setting, SuggestModal, TFile } from 'obsidian';
import type PersonalGardenPlugin from './main';
import { GardenNote } from './model';
import { StatusAction, statusActions, watchedFolderFor } from './status';
import { openNote, relativeTime, statusIcon } from './ui';

/** Picks a new status for one or more notes: grow first, then wither/prune/stone/toolbox, then the rest. */
export class StatusModal extends SuggestModal<StatusAction> {
	private actions: StatusAction[];

	/** `onlyGrow`: offer just the next stages (the Grow command, when there are several). */
	constructor(app: App, private plugin: PersonalGardenPlugin, private files: TFile[], onlyGrow = false) {
		super(app);
		const current = files.length === 1 ? plugin.index.statusOf(files[0]) : undefined;
		this.actions = statusActions(current, plugin.settings.statuses)
			.filter((a) => (files.length === 1 || a.kind !== 'remove') && (!onlyGrow || a.kind === 'grow'));
		if (files.length === 1 && !current) {
			// No status yet: offer planting it (as its watched folder's status, or the first status) first.
			const rule = watchedFolderFor(files[0].path, plugin.settings.watchedFolders);
			const plant = plugin.index.statusById(rule?.status ?? '') ?? plugin.settings.statuses[0];
			if (plant) {
				this.actions = [{ label: `${plant.verb} ${plant.emoji}`, status: plant, kind: 'grow' },
					...this.actions.filter((a) => a.status?.id !== plant.id)];
			}
		}
		const name = files.length === 1 ? files[0].basename : `${files.length} notes`;
		const now = current ? `${current.name} ${current.emoji}` : 'no status';
		this.setPlaceholder(onlyGrow
			? `${name} (${now}): ${(current?.growLabel || 'grow').toLowerCase()} into…`
			: `${name} (${now}): grow, wither, prune…`);
		this.setInstructions([
			{ command: '↑↓', purpose: 'to navigate' },
			{ command: '↵', purpose: 'to set' },
			{ command: 'esc', purpose: 'to dismiss' },
		]);
		this.modalEl.addClass('pg-status-modal');
	}

	getSuggestions(query: string): StatusAction[] {
		const q = query.toLowerCase().trim();
		if (!q) return this.actions;
		return this.actions.filter((a) =>
			a.label.toLowerCase().includes(q) || (a.status?.name.toLowerCase().includes(q) ?? 'remove'.includes(q)));
	}

	renderSuggestion(a: StatusAction, el: HTMLElement): void {
		el.addClass('pg-suggestion');
		if (a.status) statusIcon(this.app, el, a.status, 22);
		else setIcon(el.createSpan({ cls: 'pg-icon' }), 'eraser');
		const text = el.createDiv({ cls: 'pg-suggestion-text' });
		text.createDiv({ text: a.label });
		if (a.status?.description) text.createDiv({ cls: 'pg-muted pg-small', text: a.status.description });
		if (a.kind === 'grow') el.addClass('is-grow');
	}

	onChooseSuggestion(a: StatusAction): void {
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
