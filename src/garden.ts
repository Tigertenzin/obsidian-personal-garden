// The live index of garden notes, and reading/writing a note's status.
import { App, TFile, debounce, Events, getFrontMatterInfo, parseYaml } from 'obsidian';
import type { GardenSettings, GardenStatus } from './settings';
import { GardenNote, UNPLANTED } from './model';
import {
	frontmatterTags, hasExcludedTag, inAnyFolder, replaceStatusTag, resolveStatus, watchedFolderFor,
} from './status';

export class GardenIndex extends Events {
	private cache: GardenNote[] | null = null;
	private readonly notifyChanged = debounce(() => this.trigger('changed'), 400, true);

	constructor(private app: App, private getSettings: () => GardenSettings) {
		super();
	}

	/** Call when anything that affects the index changed (a note, the settings). */
	invalidate(): void {
		this.cache = null;
		this.notifyChanged();
	}

	get settings(): GardenSettings {
		return this.getSettings();
	}

	statusById(id: string): GardenStatus | undefined {
		return this.settings.statuses.find((s) => s.id === id);
	}

	/** Every note in the garden: notes with a status, plus unplanted notes in watched folders. */
	notes(): GardenNote[] {
		if (!this.cache) this.cache = this.build();
		return this.cache;
	}

	isExcluded(file: TFile, tags?: string[]): boolean {
		const s = this.settings;
		if (inAnyFolder(file.path, s.excludedFolders)) return true;
		return hasExcludedTag(tags ?? this.tagsOf(file).all, s.excludedTags);
	}

	tagsOf(file: TFile): { frontmatter: string[]; inline: string[]; all: string[] } {
		const cache = this.app.metadataCache.getFileCache(file);
		const frontmatter = frontmatterTags(cache?.frontmatter).map((t) => t.replace(/^#/, ''));
		const inline = (cache?.tags ?? []).map((t) => t.tag.replace(/^#/, ''));
		return { frontmatter, inline, all: [...new Set([...frontmatter, ...inline])] };
	}

	/** The status of a note, or undefined if it has none. */
	statusOf(file: TFile): GardenStatus | undefined {
		const t = this.tagsOf(file);
		return resolveStatus(t.frontmatter, t.inline, this.settings.statuses);
	}

	private build(): GardenNote[] {
		const s = this.settings;
		const out: GardenNote[] = [];
		const resolved = this.app.metadataCache.resolvedLinks;
		const incoming = new Map<string, number>();
		for (const from in resolved) {
			for (const to in resolved[from]) incoming.set(to, (incoming.get(to) ?? 0) + 1);
		}
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (inAnyFolder(file.path, s.excludedFolders)) continue;
			const t = this.tagsOf(file);
			if (hasExcludedTag(t.all, s.excludedTags)) continue;
			const status = resolveStatus(t.frontmatter, t.inline, s.statuses);
			if (!status && !watchedFolderFor(file.path, s.watchedFolders)) continue;
			out.push({
				path: file.path,
				name: file.basename,
				folder: file.parent?.path === '/' ? '' : (file.parent?.path ?? ''),
				status: status ? status.id : UNPLANTED,
				tags: t.all,
				mtime: file.stat.mtime,
				ctime: file.stat.ctime,
				links: Object.keys(resolved[file.path] ?? {}).length + (incoming.get(file.path) ?? 0),
			});
		}
		return out;
	}

	/** The status a note without one would be planted as: its watched folder's, or the first status. */
	plantStatusFor(file: TFile): GardenStatus | undefined {
		const rule = watchedFolderFor(file.path, this.settings.watchedFolders);
		return this.statusById(rule?.status ?? '') ?? this.settings.statuses[0];
	}

	/** Notes in watched folders that have no status. */
	unplanted(): GardenNote[] {
		return this.notes().filter((n) => n.status === UNPLANTED);
	}

	/**
	 * Sets a note's status by rewriting its frontmatter tags: every status tag is removed and the
	 * new one added (null removes the status). Inline tags in the body are not touched; the
	 * frontmatter status always wins over them.
	 */
	async setStatus(file: TFile, status: GardenStatus | null): Promise<void> {
		const statuses = this.settings.statuses;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			const tags = replaceStatusTag(fm.tags, status, statuses);
			// A singular "tag" property with a status in it would fight the new one: clean it too.
			if (fm.tag != null) {
				const rest = replaceStatusTag(fm.tag, null, statuses);
				if (rest.length) fm.tag = rest;
				else delete fm.tag;
			}
			if (tags.length) fm.tags = tags;
			else delete fm.tags;
		});
		this.invalidate();
	}

	/**
	 * Gives a note its watched folder's status if it has none (reading the frontmatter fresh, so a
	 * status a template just wrote is respected). Returns the status planted, if any.
	 */
	async plantIfMissing(file: TFile): Promise<GardenStatus | undefined> {
		const s = this.settings;
		const rule = watchedFolderFor(file.path, s.watchedFolders);
		if (!rule || inAnyFolder(file.path, s.excludedFolders)) return undefined;
		const status = this.statusById(rule.status);
		if (!status) return undefined;
		const inline = this.tagsOf(file).inline;
		// Check the file as it is on disk first, so a note that needs nothing isn't rewritten.
		const info = getFrontMatterInfo(await this.app.vault.read(file));
		let current: Record<string, unknown> = {};
		try {
			current = info.exists ? (parseYaml(info.frontmatter) ?? {}) : {};
		} catch {
			return undefined; // Broken frontmatter: leave the note alone.
		}
		const currentTags = frontmatterTags(current);
		if (resolveStatus(currentTags, inline, s.statuses)) return undefined;
		if (hasExcludedTag([...currentTags, ...inline], s.excludedTags)) return undefined;
		let planted = false;
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			const fmTags = frontmatterTags(fm);
			if (resolveStatus(fmTags, inline, s.statuses)) return;
			if (hasExcludedTag([...fmTags, ...inline], s.excludedTags)) return;
			fm.tags = replaceStatusTag(fm.tags, status, s.statuses);
			planted = true;
		});
		if (planted) this.invalidate();
		return planted ? status : undefined;
	}
}
