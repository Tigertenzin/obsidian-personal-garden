// Garden notes, filtering, sorting and the diamond layout. Pure (no Obsidian imports).
import type { Arrangement, GardenStatus } from './settings';
import { inFolder, normalizeTag } from './status';

/** Pseudo status id for notes in a watched folder that have no status yet. */
export const UNPLANTED = '__unplanted';

export interface GardenNote {
	path: string;
	/** File name without extension. */
	name: string;
	folder: string;
	/** Status id, or UNPLANTED. */
	status: string;
	/** All tags, "#" removed. */
	tags: string[];
	mtime: number;
	ctime: number;
	/** Outgoing + incoming link count, a rough measure of how connected the note is. */
	links: number;
}

export interface GardenFilter {
	/** Text matched against the name and folder (case-insensitive, every word must match); "#word" matches tags. */
	query: string;
	/** Status ids to include; empty = all. */
	statuses: string[];
	/** Folder (with subfolders); "" = all. */
	folder: string;
	/** Tag (or parent tag), without "#"; "" = all. */
	tag: string;
}

export const EMPTY_FILTER: GardenFilter = { query: '', statuses: [], folder: '', tag: '' };

export function isEmptyFilter(f: GardenFilter): boolean {
	return !f.query.trim() && !f.statuses.length && !f.folder && !f.tag;
}

export function matchesFilter(n: GardenNote, f: GardenFilter): boolean {
	if (f.statuses.length && !f.statuses.includes(n.status)) return false;
	if (f.folder && !inFolder(n.path, f.folder)) return false;
	if (f.tag) {
		const want = normalizeTag(f.tag);
		if (!n.tags.some((t) => {
			const nt = normalizeTag(t);
			return nt === want || nt.startsWith(want + '/');
		})) return false;
	}
	const q = f.query.trim().toLowerCase();
	if (q) {
		const hay = (n.name + ' ' + n.folder).toLowerCase();
		for (const word of q.split(/\s+/)) {
			if (word.startsWith('#') && word.length > 1) {
				// "#tag" matches tags starting with it, so "#man" finds #manga and #manga/shoujo.
				const want = normalizeTag(word);
				if (!n.tags.some((t) => normalizeTag(t).startsWith(want))) return false;
			} else if (!hay.includes(word)) return false;
		}
	}
	return true;
}

/** A fast, stable string hash (FNV-1a), used for a shuffle that doesn't move notes around on every change. */
export function hash(s: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

export function arrange(
	notes: GardenNote[],
	arrangement: Arrangement,
	statuses: GardenStatus[],
	seed: number,
): GardenNote[] {
	const order = (id: string) => {
		const i = statuses.findIndex((s) => s.id === id);
		return i < 0 ? statuses.length : i;
	};
	const byName = (a: GardenNote, b: GardenNote) => a.path.localeCompare(b.path);
	const out = [...notes];
	switch (arrangement) {
		case 'status':
			out.sort((a, b) => order(a.status) - order(b.status) || hash(a.path + seed) - hash(b.path + seed));
			break;
		case 'folder':
			out.sort((a, b) => a.folder.localeCompare(b.folder) || order(a.status) - order(b.status) || byName(a, b));
			break;
		case 'modified':
			out.sort((a, b) => b.mtime - a.mtime || byName(a, b));
			break;
		case 'created':
			out.sort((a, b) => b.ctime - a.ctime || byName(a, b));
			break;
		default:
			out.sort((a, b) => hash(a.path + '|' + seed) - hash(b.path + '|' + seed) || byName(a, b));
	}
	return out;
}

export interface Cell {
	row: number;
	col: number;
	/** Left/top of the tile's bounding box, in px. */
	x: number;
	y: number;
}

export interface DiamondLayout {
	/** Number of tiles on each side of the diamond. */
	side: number;
	tileW: number;
	tileH: number;
	width: number;
	height: number;
	/** One cell per tile (side²), in fill order: the first `count` hold notes, the rest are bare ground. */
	cells: Cell[];
}

/**
 * Lays `count` notes out on a square grid seen as a diamond (rotated 45°). Cells fill from the
 * top corner down, one diagonal row at a time, middle-out, so a partly filled garden still looks
 * like a diamond with the bare ground at its bottom tip.
 * `aspect` is tile height / width: 1 for a flat diamond, 0.5 for isometric.
 */
export function diamondLayout(count: number, tileW: number, aspect: number): DiamondLayout {
	const side = Math.max(1, Math.ceil(Math.sqrt(Math.max(count, 1))));
	const tileH = tileW * aspect;
	const cells: Cell[] = [];
	for (let d = 0; d <= 2 * (side - 1); d++) {
		// Cells on diagonal d (row + col = d), ordered from the middle outwards.
		const diag: Cell[] = [];
		for (let row = Math.max(0, d - (side - 1)); row <= Math.min(d, side - 1); row++) {
			const col = d - row;
			diag.push({
				row,
				col,
				x: (col - row + side - 1) * (tileW / 2),
				y: (col + row) * (tileH / 2),
			});
		}
		diag.sort((a, b) => Math.abs(a.col - a.row) - Math.abs(b.col - b.row) || a.row - b.row);
		cells.push(...diag);
	}
	return { side, tileW, tileH, width: side * tileW, height: side * tileH, cells };
}

/** Counts notes per status id. */
export function countByStatus(notes: GardenNote[]): Map<string, number> {
	const m = new Map<string, number>();
	for (const n of notes) m.set(n.status, (m.get(n.status) ?? 0) + 1);
	return m;
}

export type SortKey = 'name' | 'status' | 'folder' | 'modified' | 'created' | 'links';

export function sortNotes(
	notes: GardenNote[],
	key: SortKey,
	desc: boolean,
	statuses: GardenStatus[],
): GardenNote[] {
	const order = (id: string) => {
		const i = statuses.findIndex((s) => s.id === id);
		return i < 0 ? statuses.length : i;
	};
	const cmp: Record<SortKey, (a: GardenNote, b: GardenNote) => number> = {
		name: (a, b) => a.name.localeCompare(b.name),
		status: (a, b) => order(a.status) - order(b.status),
		folder: (a, b) => a.folder.localeCompare(b.folder),
		modified: (a, b) => a.mtime - b.mtime,
		created: (a, b) => a.ctime - b.ctime,
		links: (a, b) => a.links - b.links,
	};
	const c = cmp[key];
	const out = [...notes].sort((a, b) => c(a, b) || a.name.localeCompare(b.name));
	return desc ? out.reverse() : out;
}

/** Index of the point nearest (x, y) within `reach` px, or -1. Ties go to the later point (drawn on top). */
export function nearestPoint(points: { x: number; y: number }[], x: number, y: number, reach: number): number {
	let best = -1;
	let bestD = reach * reach;
	for (let i = 0; i < points.length; i++) {
		const dx = points[i].x - x;
		const dy = points[i].y - y;
		const d = dx * dx + dy * dy;
		if (d <= bestD) {
			bestD = d;
			best = i;
		}
	}
	return best;
}
