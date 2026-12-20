import { describe, expect, it } from 'vitest';
import { DEFAULT_STATUSES } from '../src/settings';
import { LINE_ART, lineArtUrl } from '../src/lineArt';

describe('line art', () => {
	it('has a drawing for every default status', () => {
		for (const s of DEFAULT_STATUSES) expect(LINE_ART[s.id], s.id).toBeTruthy();
	});
	it('makes self-contained SVG data URLs (no scripts, no outside references)', () => {
		for (const id of Object.keys(LINE_ART)) {
			const svg = decodeURIComponent(lineArtUrl(id)!.split(',')[1]);
			expect(svg.startsWith('<svg')).toBe(true);
			expect(svg.endsWith('</svg>')).toBe(true);
			expect(svg).not.toMatch(/<script|href=|url\(/i);
		}
		expect(lineArtUrl('nope')).toBeNull();
	});
});
