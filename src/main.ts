import { Menu, Notice, Plugin, TAbstractFile, TFile, WorkspaceLeaf } from 'obsidian';
import { GardenSettings, GardenStatus, withDefaults } from './settings';
import { GardenIndex } from './garden';
import { GardenFilter, hash, SortKey } from './model';
import { GARDEN_VIEW, GardenView } from './views/GardenView';
import { GardenSidebarView, SIDEBAR_VIEW } from './views/SidebarView';
import { confirm, StatusModal, UnplantedModal } from './modals';
import { GardenSettingTab } from './settingsTab';
import { GardenBlock } from './codeblock';
import { AutoPlanter } from './planter';
import { addStatusItems, openNote, statusIcon } from './ui';
import { growTargets, watchedFolderFor } from './status';

export default class PersonalGardenPlugin extends Plugin {
	settings!: GardenSettings;
	index!: GardenIndex;
	private statusBarEl: HTMLElement | null = null;
	private planter!: AutoPlanter;

	async onload(): Promise<void> {
		this.settings = withDefaults(await this.loadData());
		this.index = new GardenIndex(this.app, () => this.settings);
		this.planter = new AutoPlanter(this);

		this.registerView(GARDEN_VIEW, (leaf) => new GardenView(leaf, this));
		this.registerView(SIDEBAR_VIEW, (leaf) => new GardenSidebarView(leaf, this));
		this.registerHoverLinkSource(GARDEN_VIEW, { display: 'Personal Garden', defaultMod: true });
		this.registerMarkdownCodeBlockProcessor('garden', (source, el, ctx) => {
			ctx.addChild(new GardenBlock(el, this, source));
		});
		this.addSettingTab(new GardenSettingTab(this.app, this));
		this.addRibbonIcon('flower-2', 'Open the garden', () => void this.openGarden());

		this.registerCommands();
		this.registerMenus();
		this.setupStatusBar();

		// Keep the index fresh.
		const inval = () => this.index.invalidate();
		this.registerEvent(this.app.metadataCache.on('changed', inval));
		this.registerEvent(this.app.metadataCache.on('resolved', inval));
		this.registerEvent(this.app.vault.on('delete', inval));
		this.registerEvent(this.app.vault.on('rename', inval));

		// Auto-planting (see planter.ts). Registered after the layout is ready, since "create"
		// also fires for every file while the vault loads.
		this.app.workspace.onLayoutReady(() => {
			this.registerEvent(this.app.vault.on('create', (f) => this.planter.noteNew(f)));
			this.registerEvent(this.app.vault.on('modify', (f) => this.planter.noteModified(f)));
			this.registerEvent(this.app.vault.on('delete', (f) => this.planter.noteDeleted(f)));
			// Notes moved into a watched folder count as new there too.
			this.registerEvent(this.app.vault.on('rename', (f, oldPath) => {
				if (!watchedFolderFor(oldPath, this.settings.watchedFolders)) this.planter.noteNew(f);
			}));
			// Notes created while Obsidian was closed: give sync and the metadata cache a moment first.
			window.setTimeout(() => void this.planter.catchUp(), 5000);
			this.registerInterval(window.setInterval(() => this.planter.markSeen(), 60_000));
		});
	}

	onunload(): void {
		this.planter.unload();
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
		this.index.invalidate();
		this.updateStatusBar();
	}

	notify(msg: string, ms = 4000): void {
		new Notice(msg, ms);
	}

	// ---- statuses ---------------------------------------------------------------------------

	async setStatusMany(files: TFile[], status: GardenStatus | null): Promise<void> {
		if (files.length > 20 && !(await confirm(this.app, 'Change many notes?',
			`${status ? `Set ${files.length} notes to ${status.name}` : `Remove the garden status from ${files.length} notes`}?`,
			'Change them'))) return;
		let failed = 0;
		for (const f of files) {
			try {
				await this.index.setStatus(f, status);
			} catch (e) {
				failed++;
				console.error('Personal Garden: could not update', f.path, e);
			}
		}
		const what = status ? `${status.emoji} ${status.name}` : 'no status';
		const name = files.length === 1 ? `“${files[0].basename}”` : `${files.length - failed} notes`;
		this.notify(`${name} → ${what}${failed ? ` (${failed} failed, see the console)` : ''}`);
		this.updateStatusBar();
	}

	// ---- views ------------------------------------------------------------------------------

	async openGarden(filter?: Partial<GardenFilter>, sort?: SortKey, desc?: boolean): Promise<void> {
		const ws = this.app.workspace;
		let leaf: WorkspaceLeaf | null = ws.getLeavesOfType(GARDEN_VIEW)[0] ?? null;
		if (!leaf) {
			leaf = ws.getLeaf('tab');
			await leaf.setViewState({ type: GARDEN_VIEW, active: true });
		}
		await ws.revealLeaf(leaf);
		if (filter && leaf.view instanceof GardenView) leaf.view.applyFilter(filter, sort, desc);
	}

	async openSidebar(): Promise<void> {
		const ws = this.app.workspace;
		let leaf = ws.getLeavesOfType(SIDEBAR_VIEW)[0];
		if (!leaf) {
			const right = ws.getRightLeaf(false);
			if (!right) return;
			leaf = right;
			await leaf.setViewState({ type: SIDEBAR_VIEW, active: true });
		}
		await ws.revealLeaf(leaf);
	}

	openUnplantedModal(): void {
		new UnplantedModal(this.app, this).open();
	}

	// ---- commands ---------------------------------------------------------------------------

	private activeNote(): TFile | null {
		const f = this.app.workspace.getActiveFile();
		return f && f.extension === 'md' ? f : null;
	}

	private registerCommands(): void {
		this.addCommand({ id: 'open-garden', name: 'Open the garden', callback: () => void this.openGarden() });
		this.addCommand({ id: 'open-sidebar', name: 'Open the garden sidebar', callback: () => void this.openSidebar() });

		this.addCommand({
			id: 'change-status',
			name: 'Change garden status of current note…',
			checkCallback: (checking) => {
				const f = this.activeNote();
				if (!f) return false;
				if (!checking) new StatusModal(this.app, this, [f]).open();
				return true;
			},
		});
		this.addCommand({
			id: 'grow',
			name: 'Grow current note one stage (or revise/revive)',
			checkCallback: (checking) => {
				const f = this.activeNote();
				if (!f) return false;
				if (!checking) {
					const current = this.index.statusOf(f);
					if (!current) {
						// No status yet: plant it as its watched folder's status (or the first one).
						const rule = watchedFolderFor(f.path, this.settings.watchedFolders);
						const plant = this.index.statusById(rule?.status ?? '') ?? growTargets(undefined, this.settings.statuses)[0];
						if (plant) void this.setStatusMany([f], plant);
					} else {
						const targets = growTargets(current, this.settings.statuses);
						if (!targets.length) this.notify(`${current.name} ${current.emoji} doesn’t grow any further.`);
						else if (targets.length === 1) void this.setStatusMany([f], targets[0]);
						else new StatusModal(this.app, this, [f], true).open();
					}
				}
				return true;
			},
		});
		const direct: [string, string, string][] = [
			['wither', 'Wither current note', 'withered'],
			['prune', 'Mark current note for pruning', 'pruning'],
			['stone', 'Turn current note to stone', 'stone'],
			['toolbox', 'Put current note in the toolbox', 'toolbox'],
			['plant', 'Plant current note as a sapling', 'sapling'],
		];
		for (const [id, name, statusId] of direct) {
			this.addCommand({
				id,
				name,
				checkCallback: (checking) => {
					const f = this.activeNote();
					const st = this.index.statusById(statusId);
					if (!f || !st) return false;
					if (!checking) void this.setStatusMany([f], st);
					return true;
				},
			});
		}
		this.addCommand({
			id: 'remove-status',
			name: 'Remove garden status from current note',
			checkCallback: (checking) => {
				const f = this.activeNote();
				if (!f || !this.index.statusOf(f)) return false;
				if (!checking) void this.setStatusMany([f], null);
				return true;
			},
		});
		this.addCommand({
			id: 'find-unplanted',
			name: 'Find notes missing a garden status (watched folders)',
			callback: () => this.openUnplantedModal(),
		});
		this.addCommand({
			id: 'show-unplanted',
			name: 'Show notes missing a garden status in the garden',
			callback: () => void this.openGarden({ statuses: ['__unplanted'] }, 'created', true),
		});
		this.addCommand({
			id: 'show-tending',
			name: 'Show saplings and notes to prune (longest untouched first)',
			callback: () => void this.openGarden({ statuses: ['sapling', 'pruning'] }, 'modified', false),
		});
		this.addCommand({
			id: 'tend-random',
			name: 'Tend a random sapling',
			callback: () => void this.tend('random'),
		});
		this.addCommand({
			id: 'tend-oldest',
			name: 'Tend the longest-untouched sapling',
			callback: () => void this.tend('oldest'),
		});
	}

	private async tend(mode: 'random' | 'oldest'): Promise<void> {
		const saplings = this.index.notes().filter((n) => n.status === 'sapling');
		if (!saplings.length) {
			this.notify('No saplings to tend. 🌿');
			return;
		}
		const active = this.app.workspace.getActiveFile()?.path;
		const pool = saplings.length > 1 ? saplings.filter((n) => n.path !== active) : saplings;
		const pick = mode === 'random'
			? pool[hash(String(Math.random())) % pool.length]
			: pool.reduce((a, b) => (b.mtime < a.mtime ? b : a));
		await openNote(this.app, pick.path);
	}

	private registerMenus(): void {
		this.registerEvent(this.app.workspace.on('file-menu', (menu: Menu, file: TAbstractFile) => {
			if (!(file instanceof TFile) || file.extension !== 'md') return;
			menu.addItem((item) => {
				item.setTitle('Garden status').setIcon('sprout').setSection('action');
				const sub = (item as unknown as { setSubmenu?: () => Menu }).setSubmenu?.();
				if (sub) addStatusItems(sub, this, [file]);
				else item.onClick(() => new StatusModal(this.app, this, [file]).open());
			});
		}));
		this.registerEvent(this.app.workspace.on('files-menu', (menu: Menu, files: TAbstractFile[]) => {
			const notes = files.filter((f): f is TFile => f instanceof TFile && f.extension === 'md');
			if (!notes.length) return;
			menu.addItem((item) => item.setTitle(`Garden status (${notes.length} notes)…`).setIcon('sprout').setSection('action')
				.onClick(() => new StatusModal(this.app, this, notes).open()));
		}));
	}

	// ---- status bar -------------------------------------------------------------------------

	private setupStatusBar(): void {
		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass('pg-statusbar', 'mod-clickable');
		this.statusBarEl.addEventListener('click', () => {
			const f = this.activeNote();
			if (f) new StatusModal(this.app, this, [f]).open();
		});
		this.registerEvent(this.app.workspace.on('file-open', () => this.updateStatusBar()));
		this.registerEvent(this.app.metadataCache.on('changed', (f) => {
			if (f === this.app.workspace.getActiveFile()) this.updateStatusBar();
		}));
		this.app.workspace.onLayoutReady(() => this.updateStatusBar());
	}

	updateStatusBar(): void {
		const el = this.statusBarEl;
		if (!el) return;
		el.empty();
		const f = this.activeNote();
		if (!this.settings.statusBar || !f || this.index.isExcluded(f)) {
			el.hide();
			return;
		}
		el.show();
		const st = this.index.statusOf(f);
		statusIcon(this.app, el, st ?? '__unplanted', 14);
		el.createSpan({ text: st ? st.name : 'No status' });
		el.setAttribute('aria-label', 'Garden status: click to change');
		el.setAttribute('data-tooltip-position', 'top');
	}
}
