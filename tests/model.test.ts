import { describe, expect, it } from 'vitest';
import { DEFAULT_STATUSES } from '../src/settings';
import { arrange, diamondLayout, fitIconSize, gardenLayout, nearestPoint, normalizeFilter, EMPTY_FILTER, GardenNote, matchesFilter, sortNotes, UNPLANTED } from '../src/model';
import { parseBlock } from '../src/blockOptions';

const note = (path: string, status: string, extra: Partial<GardenNote> = {}): GardenNote => ({
	path, name: path.split('/').pop()!.replace(/\.md$/, ''), folder: path.split('/').slice(0, -1).join('/'),
	status, tags: [], mtime: 0, ctime: 0, links: 0, ...extra,
});

describe('diamond layout', () => {
	it('uses a square big enough for every note', () => {
		expect(diamondLayout(0, 20, 0.5).side).toBe(1);
		expect(diamondLayout(1, 20, 0.5).side).toBe(1);
		expect(diamondLayout(10, 20, 0.5).side).toBe(4);
		expect(diamondLayout(16, 20, 0.5).cells.length).toBe(16);
	});
	it('places every tile once, inside the bounds', () => {
		const l = diamondLayout(50, 20, 0.5);
		const keys = new Set(l.cells.map((c) => `${c.row},${c.col}`));
		expect(keys.size).toBe(l.side * l.side);
		for (const c of l.cells) {
			expect(c.x).toBeGreaterThanOrEqual(0);
			expect(c.x + l.tileW).toBeLessThanOrEqual(l.width + 0.001);
			expect(c.y + l.tileH).toBeLessThanOrEqual(l.height + 0.001);
		}
	});
	it('fills from the top corner down', () => {
		const l = diamondLayout(9, 20, 1);
		expect(l.cells[0]).toMatchObject({ row: 0, col: 0, y: 0 });
		const ys = l.cells.map((c) => c.y);
		expect([...ys].sort((a, b) => a - b)).toEqual(ys);
	});
});

describe('filters', () => {
	const n = note('07 - Reading/Some Book.md', 'sapling', { tags: ['review', 'manga/shoujo'] });
	it('matches status, folder, tag and words', () => {
		expect(matchesFilter(n, EMPTY_FILTER)).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, statuses: ['sprout'] })).toBe(false);
		expect(matchesFilter(n, { ...EMPTY_FILTER, statuses: ['sprout', 'sapling'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, folders: ['07 - Reading'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, folders: ['08 - Personal'] })).toBe(false);
		expect(matchesFilter(n, { ...EMPTY_FILTER, tags: ['manga'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, tags: ['#Review'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, tags: ['man'] })).toBe(false);
		expect(matchesFilter(n, { ...EMPTY_FILTER, query: 'book reading' })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, query: 'book movie' })).toBe(false);
		expect(matchesFilter(n, { ...EMPTY_FILTER, query: 'book #man' })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, query: '#movie' })).toBe(false);
	});
	it('matches any of several folders or tags', () => {
		expect(matchesFilter(n, { ...EMPTY_FILTER, folders: ['08 - Personal', '07 - Reading'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, tags: ['movie', 'manga'] })).toBe(true);
		expect(matchesFilter(n, { ...EMPTY_FILTER, tags: ['movie', 'anime'] })).toBe(false);
	});
	it('reads filters saved by older versions', () => {
		expect(normalizeFilter({ query: 'x', statuses: ['sapling'], folder: 'A', tag: 'b' } as never))
			.toEqual({ query: 'x', statuses: ['sapling'], folders: ['A'], tags: ['b'] });
		expect(normalizeFilter(null)).toEqual(EMPTY_FILTER);
	});
});

describe('ordering', () => {
	const notes = [
		note('b.md', 'thriving', { mtime: 3, links: 5 }),
		note('a.md', 'sapling', { mtime: 1, links: 0 }),
		note('c.md', UNPLANTED, { mtime: 2, links: 2 }),
	];
	it('arranges by status in status order, unplanted last', () => {
		expect(arrange(notes, 'status', DEFAULT_STATUSES, 1).map((x) => x.status)).toEqual(['sapling', 'thriving', UNPLANTED]);
	});
	it('a random arrangement is stable for a seed and keeps every note', () => {
		const a = arrange(notes, 'random', DEFAULT_STATUSES, 42).map((x) => x.path);
		expect(arrange(notes, 'random', DEFAULT_STATUSES, 42).map((x) => x.path)).toEqual(a);
		expect([...a].sort()).toEqual(['a.md', 'b.md', 'c.md']);
	});
	it('sorts the list', () => {
		expect(sortNotes(notes, 'modified', false, DEFAULT_STATUSES).map((x) => x.path)).toEqual(['a.md', 'c.md', 'b.md']);
		expect(sortNotes(notes, 'links', true, DEFAULT_STATUSES).map((x) => x.path)).toEqual(['b.md', 'c.md', 'a.md']);
		expect(sortNotes(notes, 'name', false, DEFAULT_STATUSES).map((x) => x.path)).toEqual(['a.md', 'b.md', 'c.md']);
	});
});

describe('code block options', () => {
	it('parses statuses by id or name, and other keys', () => {
		const o = parseBlock('status: Sapling, sprout, unplanted\nfolder: /07 - Reading/\ntag: #review\narrange: status\nsize: 20\nlegend: no', DEFAULT_STATUSES);
		expect(o.statuses).toEqual(['sapling', 'sprout', UNPLANTED]);
		expect(o.folder).toBe('07 - Reading');
		expect(o.tag).toBe('review');
		expect(o.arrange).toBe('status');
		expect(o.size).toBe(20);
		expect(o.legend).toBe(false);
	});
	it('has sensible defaults', () => {
		expect(parseBlock('', DEFAULT_STATUSES)).toEqual({ statuses: [], folder: '', tag: '', arrange: null, size: 0, legend: true });
	});
});

describe('hover hit-testing', () => {
	const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 5, y: 5 }];
	it('picks the nearest point, or none out of reach', () => {
		expect(nearestPoint(pts, 1, 1, 8)).toBe(0);
		expect(nearestPoint(pts, 9, -1, 8)).toBe(1);
		expect(nearestPoint(pts, 5, 4, 8)).toBe(2);
		expect(nearestPoint(pts, 50, 50, 8)).toBe(-1);
		expect(nearestPoint([], 0, 0, 8)).toBe(-1);
	});
	it('covers the whole diamond: every point between neighbours belongs to some note', () => {
		const l = diamondLayout(100, 20, 0.5);
		const centers = l.cells.map((c) => ({ x: c.x + 10, y: c.y + 5 }));
		// Walk diagonally across the middle: never a gap.
		for (let t = 0; t <= 1; t += 0.01) {
			const x = l.width * (0.25 + 0.5 * t), y = l.height * (0.25 + 0.5 * t);
			expect(nearestPoint(centers, x, y, 15)).toBeGreaterThanOrEqual(0);
		}
	});
});

describe('shapes and fitting', () => {
	it('lays a square grid out row by row', () => {
		const l = gardenLayout(5, 10, 'square');
		expect(l.side).toBe(3);
		expect(l.cells.slice(0, 4).map((c) => [c.row, c.col])).toEqual([[0, 0], [0, 1], [0, 2], [1, 0]]);
		expect(l.height).toBe(30);
	});
	it('isometric is half as tall as the flat diamond', () => {
		expect(gardenLayout(100, 20, 'isometric').height).toBe(gardenLayout(100, 20, 'flat').height / 2);
	});
	it('fits the box: wider spacing means smaller icons, and a cap applies', () => {
		const a = fitIconSize(400, 1000, 600, 'isometric', 1);
		const b = fitIconSize(400, 1000, 600, 'isometric', 1.5);
		expect(b).toBeLessThan(a);
		expect(fitIconSize(1, 1000, 600, 'isometric', 1, 48)).toBe(48);
		// The garden it makes really fits.
		const l = gardenLayout(400, a * 1, 'flat');
		expect(l.width).toBeLessThanOrEqual(1000);
	});
});
