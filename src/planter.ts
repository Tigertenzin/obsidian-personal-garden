// Auto-planting: gives new notes in watched folders their folder's status.
//
// Nothing polls. The plugin listens to Obsidian's own vault events:
// - "create" (and "rename" into a watched folder) starts a short timer for that note;
// - every "modify" of that note restarts the timer, so the status is only added once the note
//   has been quiet for the delay (a template that's still writing pushes it back);
// - after planting, the note is watched for another minute: if a late template rewrites the
//   frontmatter and drops the status, it is planted again;
// - when Obsidian starts, notes created while it was closed (synced from the phone, say) are
//   caught up: watched-folder notes without a status created after Obsidian last ran here.
import { TAbstractFile, TFile } from 'obsidian';
import type PersonalGardenPlugin from './main';
import { inAnyFolder, watchedFolderFor } from './status';

/** How long a planted note keeps being watched for a late template dropping its status. */
const WATCH_AFTER_MS = 60_000;
/** Catching up more notes than this at startup needs a person (a restored backup, a new device…). */
const CATCH_UP_LIMIT = 50;
const LAST_SEEN_KEY = 'personal-garden-last-seen';

export class AutoPlanter {
	private pending = new Map<TFile, number>();
	private watchUntil = new Map<TFile, number>();
	private planted = new Set<TFile>();

	constructor(private plugin: PersonalGardenPlugin) {}

	private get settings() {
		return this.plugin.settings;
	}

	private isCandidate(f: TAbstractFile): f is TFile {
		return this.settings.autoPlant && f instanceof TFile && f.extension === 'md'
			&& !!watchedFolderFor(f.path, this.settings.watchedFolders)
			&& !inAnyFolder(f.path, this.settings.excludedFolders);
	}

	/** A note was created, or moved into a watched folder. */
	noteNew(f: TAbstractFile): void {
		if (this.isCandidate(f)) this.schedule(f);
	}

	/** A note changed: if it's waiting to be planted (or was just planted), check it again once it's quiet. */
	noteModified(f: TAbstractFile): void {
		if (!(f instanceof TFile)) return;
		const until = this.watchUntil.get(f);
		if (this.pending.has(f) || (until && until > Date.now())) {
			if (this.isCandidate(f)) this.schedule(f);
		} else if (until) this.watchUntil.delete(f);
	}

	noteDeleted(f: TAbstractFile): void {
		if (!(f instanceof TFile)) return;
		const t = this.pending.get(f);
		if (t) window.clearTimeout(t);
		this.pending.delete(f);
		this.watchUntil.delete(f);
		this.planted.delete(f);
	}

	private schedule(f: TFile): void {
		const prev = this.pending.get(f);
		if (prev) window.clearTimeout(prev);
		this.pending.set(f, window.setTimeout(() => void this.check(f), Math.max(250, this.settings.autoPlantDelayMs)));
	}

	private async check(f: TFile): Promise<void> {
		this.pending.delete(f);
		// Deleted, or moved out of the watched folders, in the meantime.
		if (this.plugin.app.vault.getAbstractFileByPath(f.path) !== f || !this.isCandidate(f)) return;
		try {
			const status = await this.plugin.index.plantIfMissing(f);
			if (status) {
				const again = this.planted.has(f);
				this.planted.add(f);
				this.plugin.notify(again
					? `Planted “${f.basename}” again as ${status.emoji} ${status.name} (its status was overwritten)`
					: `Planted “${f.basename}” as ${status.emoji} ${status.name}`);
			}
			if (!this.watchUntil.has(f)) this.watchUntil.set(f, Date.now() + WATCH_AFTER_MS);
		} catch (e) {
			console.error('Personal Garden: could not plant', f.path, e);
		}
	}

	// ---- notes created while Obsidian was closed ----------------------------------------------

	private lastSeen(): number | null {
		const v = Number(this.plugin.app.loadLocalStorage(LAST_SEEN_KEY));
		return Number.isFinite(v) && v > 0 ? v : null;
	}

	/** Remembers that Obsidian was running until now (per device, so each device catches up its own notes). */
	markSeen(): void {
		this.plugin.app.saveLocalStorage(LAST_SEEN_KEY, String(Date.now()));
	}

	/**
	 * Plants watched-folder notes without a status that were created since Obsidian last ran on
	 * this device. The first time (no record yet) it only starts the record, so existing notes
	 * are never touched.
	 */
	async catchUp(): Promise<void> {
		const since = this.lastSeen();
		this.markSeen();
		if (!since || !this.settings.autoPlant) return;
		const files = this.plugin.index.unplanted()
			.filter((n) => n.ctime > since)
			.map((n) => this.plugin.app.vault.getAbstractFileByPath(n.path))
			.filter((f): f is TFile => f instanceof TFile);
		if (!files.length) return;
		if (files.length > CATCH_UP_LIMIT) {
			this.plugin.notify(`${files.length} new notes in watched folders have no garden status. ` +
				'Too many to plant automatically: use “Find notes missing a garden status” to review them.', 20000);
			return;
		}
		let n = 0;
		for (const f of files) if (await this.plugin.index.plantIfMissing(f)) n++;
		if (n) this.plugin.notify(`Planted ${n} note${n === 1 ? '' : 's'} created while Obsidian was closed.`);
	}

	unload(): void {
		for (const t of this.pending.values()) window.clearTimeout(t);
		this.pending.clear();
		this.markSeen();
	}
}
