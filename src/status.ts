// Pure helpers for reading and writing garden statuses. No Obsidian imports, so they can be unit tested.
import type { GardenStatus, WatchedFolder } from './settings';

/**
 * Normalizes a tag for comparison: no "#", lower case, and only letters, digits and "/_-" kept,
 * so "#garden/Sapling🌱", "garden/sapling" and "garden/Sapling" all match.
 */
export function normalizeTag(tag: string): string {
	return tag.replace(/^#/, '').toLowerCase().replace(/[^\p{L}\p{N}/_-]/gu, '');
}

/** The status a tag stands for, if any. */
export function statusForTag(tag: string, statuses: GardenStatus[]): GardenStatus | undefined {
	const n = normalizeTag(tag);
	if (!n) return undefined;
	return statuses.find((s) => normalizeTag(s.tag) === n);
}

/** Reads a frontmatter "tags" (or "tag") value, which may be a list or a comma/space separated string. */
export function frontmatterTags(fm: Record<string, unknown> | null | undefined): string[] {
	if (!fm) return [];
	const out: string[] = [];
	for (const key of ['tags', 'tag']) {
		const v = fm[key];
		if (Array.isArray(v)) {
			for (const t of v) if (t != null && String(t).trim()) out.push(String(t).trim());
		} else if (typeof v === 'string') {
			for (const t of v.split(/[,\s]+/)) if (t.trim()) out.push(t.trim());
		}
	}
	return out;
}

/**
 * The status of a note. Frontmatter tags win; inline tags in the body are only used when the
 * frontmatter has no status (so a note that lists every status in its text, like a legend,
 * still gets the one in its frontmatter).
 */
export function resolveStatus(
	fmTags: string[],
	inlineTags: string[],
	statuses: GardenStatus[],
): GardenStatus | undefined {
	for (const t of fmTags) {
		const s = statusForTag(t, statuses);
		if (s) return s;
	}
	for (const t of inlineTags) {
		const s = statusForTag(t, statuses);
		if (s) return s;
	}
	return undefined;
}

/**
 * Returns the new frontmatter "tags" list with every status tag removed and `status`'s tag added
 * (or none added when `status` is null). Other tags keep their order; the status goes where the
 * old one was, or at the end.
 */
export function replaceStatusTag(
	current: unknown,
	status: GardenStatus | null,
	statuses: GardenStatus[],
): string[] {
	const list = frontmatterTags({ tags: current });
	const out: string[] = [];
	let insertAt = -1;
	for (const t of list) {
		if (statusForTag(t, statuses)) {
			if (insertAt < 0) insertAt = out.length;
			continue;
		}
		if (!out.includes(t)) out.push(t);
	}
	if (status) {
		if (insertAt < 0) out.push(status.tag);
		else out.splice(insertAt, 0, status.tag);
	}
	return out;
}

/** Path helpers: is `path` inside `folder` (or one of its subfolders)? Empty folder = whole vault. */
export function inFolder(path: string, folder: string): boolean {
	const f = folder.replace(/^\/+|\/+$/g, '');
	if (!f) return true;
	return path === f || path.startsWith(f + '/');
}

/** The watched folder rule for a path: the most specific (longest) matching folder wins. */
export function watchedFolderFor(path: string, watched: WatchedFolder[]): WatchedFolder | undefined {
	let best: WatchedFolder | undefined;
	for (const w of watched) {
		if (!w.folder.trim()) continue;
		if (inFolder(path, w.folder) && (!best || w.folder.length > best.folder.length)) best = w;
	}
	return best;
}

export function hasExcludedTag(tags: string[], excluded: string[]): boolean {
	if (!excluded.length) return false;
	const ex = excluded.map(normalizeTag).filter(Boolean);
	return tags.some((t) => {
		const n = normalizeTag(t);
		return ex.some((e) => n === e || n.startsWith(e + '/'));
	});
}

export function inAnyFolder(path: string, folders: string[]): boolean {
	return folders.some((f) => f.trim() && inFolder(path, f));
}

/** An action offered when changing a note's status. */
export interface StatusAction {
	label: string;
	/** null = remove the status. */
	status: GardenStatus | null;
	kind: 'grow' | 'primary' | 'other' | 'remove';
}

/** Ids of the statuses offered right after "Grow", in this order (when they exist). */
export const PRIMARY_ACTION_IDS = ['withered', 'pruning', 'stone', 'toolbox'];

/**
 * The actions for a note with status `current`: grow one stage (if it can), then wither, prune,
 * stone and toolbox, then every other status, then removing the status. The current status is
 * never offered.
 */
export function statusActions(current: GardenStatus | undefined, statuses: GardenStatus[]): StatusAction[] {
	const out: StatusAction[] = [];
	const used = new Set<string>();
	if (current) used.add(current.id);
	for (const grow of growTargets(current, statuses)) {
		if (!current || used.has(grow.id)) continue;
		out.push({ label: `${current.growLabel || 'Grow'} → ${grow.name} ${grow.emoji}`, status: grow, kind: 'grow' });
		used.add(grow.id);
	}
	for (const id of PRIMARY_ACTION_IDS) {
		const s = statuses.find((x) => x.id === id);
		if (s && !used.has(s.id)) {
			out.push({ label: `${s.verb} ${s.emoji}`, status: s, kind: 'primary' });
			used.add(s.id);
		}
	}
	for (const s of statuses) {
		if (used.has(s.id)) continue;
		out.push({ label: `${s.verb} ${s.emoji}`, status: s, kind: 'other' });
		used.add(s.id);
	}
	if (current) out.push({ label: 'Remove garden status', status: null, kind: 'remove' });
	return out;
}

/**
 * Where the "Grow" command can take `current` (first = the usual next stage). A note without a
 * status can be planted as the first status.
 */
export function growTargets(current: GardenStatus | undefined, statuses: GardenStatus[]): GardenStatus[] {
	if (!current) return statuses.slice(0, 1);
	return current.growsInto
		.map((id) => statuses.find((s) => s.id === id))
		.filter((s): s is GardenStatus => !!s && s.id !== current.id);
}
