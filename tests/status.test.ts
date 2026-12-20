import { describe, expect, it } from 'vitest';
import { DEFAULT_STATUSES, withDefaults } from '../src/settings';
import {
	frontmatterTags, growTargets, hasExcludedTag, inFolder, normalizeTag, replaceStatusTag, resolveStatus,
	statusActions, statusForTag, watchedFolderFor,
} from '../src/status';

const S = DEFAULT_STATUSES;
const byId = (id: string) => S.find((s) => s.id === id)!;

describe('matching tags to statuses', () => {
	it('ignores case, "#" and emoji', () => {
		expect(normalizeTag('#garden/Sapling🌱')).toBe('garden/sapling');
		expect(statusForTag('garden/Sapling', S)?.id).toBe('sapling');
		expect(statusForTag('#garden/sapling🌱', S)?.id).toBe('sapling');
		expect(statusForTag('garden/Thriving🌺', S)?.id).toBe('thriving');
		expect(statusForTag('garden/style-guide', S)).toBeUndefined();
		expect(statusForTag('garden', S)).toBeUndefined();
	});

	it('reads list and string frontmatter tags', () => {
		expect(frontmatterTags({ tags: ['a', 'garden/Sprout🌷'] })).toEqual(['a', 'garden/Sprout🌷']);
		expect(frontmatterTags({ tags: 'a, b c' })).toEqual(['a', 'b', 'c']);
		expect(frontmatterTags({ tags: null })).toEqual([]);
		expect(frontmatterTags({ tag: 'x' })).toEqual(['x']);
		expect(frontmatterTags(undefined)).toEqual([]);
	});

	it('prefers the frontmatter status over inline tags', () => {
		const inline = ['garden/Sapling🌱', 'garden/Sprout🌷', 'garden/Thriving🌺'];
		expect(resolveStatus(['dashboard', 'garden/Grove🦉'], inline, S)?.id).toBe('grove');
		expect(resolveStatus([], ['garden/Withered🥀'], S)?.id).toBe('withered');
		expect(resolveStatus(['review'], [], S)).toBeUndefined();
	});
});

describe('writing a status', () => {
	it('replaces the old status in place and keeps other tags', () => {
		expect(replaceStatusTag(['review', 'manga', 'garden/Sprout🌷', 'x'], byId('thriving'), S))
			.toEqual(['review', 'manga', 'garden/Thriving🌺', 'x']);
	});
	it('adds a status at the end when there was none', () => {
		expect(replaceStatusTag(['quick-note'], byId('sapling'), S)).toEqual(['quick-note', 'garden/Sapling🌱']);
		expect(replaceStatusTag(undefined, byId('sapling'), S)).toEqual(['garden/Sapling🌱']);
		expect(replaceStatusTag('a, b', byId('stone'), S)).toEqual(['a', 'b', 'garden/Stone🪨']);
	});
	it('removes every status, including duplicates and emoji-less ones', () => {
		expect(replaceStatusTag(['garden/Sapling', 'a', 'garden/Sprout🌷'], null, S)).toEqual(['a']);
		expect(replaceStatusTag(['garden/Sapling', 'a', 'garden/Sprout🌷'], byId('withered'), S))
			.toEqual(['garden/Withered🥀', 'a']);
	});
	it('leaves non-status garden tags alone', () => {
		expect(replaceStatusTag(['garden/style-guide'], byId('sapling'), S)).toEqual(['garden/style-guide', 'garden/Sapling🌱']);
	});
});

describe('actions', () => {
	const ids = (a: { status: { id: string } | null }[]) => a.map((x) => x.status?.id ?? 'remove');
	const all = ['sapling', 'sprout', 'thriving', 'withered', 'pruning', 'stone', 'toolbox', 'grove'];
	it('always lists every status in settings order, then remove', () => {
		expect(ids(statusActions(byId('sapling'), S))).toEqual([...all, 'remove']);
		expect(ids(statusActions(byId('stone'), S))).toEqual([...all, 'remove']);
		expect(ids(statusActions(undefined, S))).toEqual(all);
	});
	it('marks the current status and the next stages', () => {
		const a = statusActions(byId('sapling'), S);
		expect(a.find((x) => x.kind === 'current')?.status?.id).toBe('sapling');
		expect(a.filter((x) => x.kind === 'next').map((x) => [x.status?.id, x.hint])).toEqual([['sprout', 'Grow']]);
		const p = statusActions(byId('pruning'), S).filter((x) => x.kind === 'next');
		expect(p.map((x) => [x.status?.id, x.hint])).toEqual([['sapling', 'Revise'], ['sprout', 'Revise'], ['thriving', 'Revise']]);
		const w = statusActions(byId('withered'), S).filter((x) => x.kind === 'next');
		expect(w.map((x) => [x.status?.id, x.hint])).toEqual([['sapling', 'Revive'], ['pruning', 'Revive']]);
		expect(statusActions(byId('thriving'), S).some((x) => x.kind === 'next')).toBe(false);
	});
	it('suggests planting a note without a status', () => {
		const a = statusActions(undefined, S, byId('stone'));
		expect(a.filter((x) => x.kind === 'next').map((x) => [x.status?.id, x.hint])).toEqual([['stone', 'Plant']]);
		expect(a.some((x) => x.kind === 'remove' || x.kind === 'current')).toBe(false);
	});
	it('grow targets follow the stages', () => {
		const ids = (x: { id: string }[]) => x.map((s) => s.id);
		expect(ids(growTargets(byId('sapling'), S))).toEqual(['sprout']);
		expect(ids(growTargets(byId('sprout'), S))).toEqual(['thriving']);
		expect(ids(growTargets(byId('pruning'), S))).toEqual(['sapling', 'sprout', 'thriving']);
		expect(ids(growTargets(byId('withered'), S))).toEqual(['sapling', 'pruning']);
		expect(growTargets(byId('thriving'), S)).toEqual([]);
		expect(ids(growTargets(undefined, S))).toEqual(['sapling']);
	});
});

describe('folders and exclusions', () => {
	it('matches folders and subfolders but not prefixes of names', () => {
		expect(inFolder('07 - Reading/a.md', '07 - Reading')).toBe(true);
		expect(inFolder('07 - Reading/sub/a.md', '07 - Reading/')).toBe(true);
		expect(inFolder('07 - Reading2/a.md', '07 - Reading')).toBe(false);
		expect(inFolder('x.md', '')).toBe(true);
	});
	it('uses the most specific watched folder', () => {
		const w = [{ folder: 'A', status: 'sapling' }, { folder: 'A/B', status: 'stone' }];
		expect(watchedFolderFor('A/B/c.md', w)?.status).toBe('stone');
		expect(watchedFolderFor('A/c.md', w)?.status).toBe('sapling');
		expect(watchedFolderFor('C/c.md', w)).toBeUndefined();
	});
	it('excludes nested tags', () => {
		expect(hasExcludedTag(['dashboard'], ['dashboard'])).toBe(true);
		expect(hasExcludedTag(['#Dashboard/home'], ['dashboard'])).toBe(true);
		expect(hasExcludedTag(['dashboards'], ['dashboard'])).toBe(false);
	});
});

describe('settings', () => {
	it('fills in missing fields', () => {
		const s = withDefaults({ statuses: [{ id: 'sapling', name: 'Seed' } as never], autoPlant: false });
		expect(s.autoPlant).toBe(false);
		expect(s.statuses[0].name).toBe('Seed');
		expect(s.statuses[0].tag).toBe('garden/Sapling🌱');
		expect(s.watchedFolders.length).toBe(2);
	});
	it('migrates the old single "grows into" value', () => {
		const s = withDefaults({ statuses: [
			{ id: 'sapling', growsInto: 'thriving' }, { id: 'x', growsInto: '' },
			{ id: 'pruning', growsInto: 'thriving' }, { id: 'withered', growsInto: '' },
		] as never });
		expect(s.statuses[0].growsInto).toEqual(['thriving']); // changed by the user: kept
		expect(s.statuses[1].growsInto).toEqual([]);
		expect(s.statuses[2].growsInto).toEqual(['sapling', 'sprout', 'thriving']); // old default: new default
		expect(s.statuses[3].growsInto).toEqual(['sapling', 'pruning']);
	});
	it('does not share default objects between loads', () => {
		const a = withDefaults(null);
		a.watchedFolders.push({ folder: 'x', status: 'sapling' });
		expect(withDefaults(null).watchedFolders.length).toBe(2);
	});
});
