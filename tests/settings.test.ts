import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_STATE, normalizePageState, withDefaults } from '../src/settings';

describe('normalizePageState', () => {
	it('gives the defaults for nothing saved', () => {
		expect(normalizePageState(null)).toEqual(DEFAULT_PAGE_STATE);
		expect(normalizePageState('junk')).toEqual(DEFAULT_PAGE_STATE);
	});

	it('keeps what was saved and fills in the rest', () => {
		const p = normalizePageState({ zoom: 2, sort: 'links', open: { filter: false } });
		expect(p.zoom).toBe(2);
		expect(p.sort).toBe('links');
		expect(p.open).toEqual({ display: false, filter: false, sort: true });
		expect(p.filter).toEqual({ query: '', statuses: [], folders: [], tags: [] });
	});

	it('drops leftovers of the old floating panel', () => {
		const p = normalizePageState({ panelOpen: true, sections: { filters: true }, displayOpen: true }) as unknown as Record<string, unknown>;
		expect(p.panelOpen).toBeUndefined();
		expect(p.sections).toBeUndefined();
		expect(p.displayOpen).toBeUndefined();
	});

	it('reads the old single folder and tag filter', () => {
		const p = normalizePageState({ filter: { query: '', statuses: [], folder: '07 - Reading', tag: 'book' } });
		expect(p.filter.folders).toEqual(['07 - Reading']);
		expect(p.filter.tags).toEqual(['book']);
	});

	it('is what withDefaults uses for settings saved with a page', () => {
		expect(withDefaults({ page: { zoom: 3 } as never }).page.zoom).toBe(3);
	});
});

describe('sidebarTendCount', () => {
	it('starts at 10, and a count left at the old default (8) becomes 10', () => {
		expect(withDefaults({}).sidebarTendCount).toBe(10);
		expect(withDefaults({ sidebarTendCount: 8 }).sidebarTendCount).toBe(10);
		expect(withDefaults({ sidebarTendCount: 15 }).sidebarTendCount).toBe(15);
	});
});
