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

/** One entry in the change-status list. */
export interface StatusAction {
	label: string;
	/** null = remove the status. */
	status: GardenStatus | null;
	/**
	 * current: the note's status now (shown, so the list never shifts, but does nothing);
	 * next: a stage this note moves on to; other: any other status; remove: clear the status.
	 */
	kind: 'current' | 'next' | 'other' | 'remove';
	/** For "next": what moving on is called (Grow, Revise, Revive, Plant). */
	hint?: string;
}

/**
 * The change-status list for a note. Always the same order, the statuses' order in settings
 * (so each one keeps its place and number), then "Remove garden status" when the note has one.
 * The note's current status is in the list, marked current; the stages it moves on to are
 * marked next. A note without a status gets `plantAs` (its watched folder's status, or the first
 * status) marked next.
 */
export function statusActions(
	current: GardenStatus | undefined,
	statuses: GardenStatus[],
	plantAs?: GardenStatus,
): StatusAction[] {
	const next = current ? growTargets(current, statuses) : [plantAs ?? statuses[0]].filter(Boolean);
	const hint = current ? (current.growLabel || 'Grow') : 'Plant';
	const out: StatusAction[] = statuses.map((s) => {
		const label = `${s.name} ${s.emoji}`;
		if (current && s.id === current.id) return { label, status: s, kind: 'current' };
		if (next.some((n) => n.id === s.id)) return { label, status: s, kind: 'next', hint };
		return { label, status: s, kind: 'other' };
	});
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
