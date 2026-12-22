// Built-in line-art icons, one per default status plus unplanted (original drawings for this plugin,
// refined one by one with the user on 2026-12-20).
// Each is a 40 × 54 drawing standing on a ground line at the bottom, drawn with strokes only,
// so it reads as a little plant/object in the garden. Used when Settings → Icons is "Line art".

import { UNPLANTED } from './model';

const S = (body: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 54" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">${body}</svg>`;

const GREEN = '#5f9e46';
const PINK = '#d4568f';
const BROWN = '#8a5a32';
const GREY = '#878787';
const AMBER = '#c98a2b';
const PINE = '#2f7a52';

export const LINE_ART: Record<string, string> = {
	// Unplanted: a bare mound of soil, waiting.
	[UNPLANTED]: S(`
		<path d="M9 52c1-6 6-9 11-9s10 3 11 9" stroke="${BROWN}"/>
		<path d="M6 52h28" stroke="${BROWN}"/>`),
	// A stem with two small leaves.
	// The ground is drawn last, so it sits over the bottom of the stem.
	sapling: S(`
		<path d="M20 52V38" stroke="${GREEN}"/>
		<path d="M20 42c-1-5-5-8-10-8 0 5 4 8 10 8z" stroke="${GREEN}"/>
		<path d="M20 39c1-5 5-8 10-8 0 5-4 8-10 8z" stroke="${GREEN}"/>
		<path d="M12 52h16" stroke="${BROWN}"/>`),
	// Taller, with a closed tulip bud.
	sprout: S(`
		<path d="M20 52V30" stroke="${GREEN}"/>
		<path d="M20 46c-2-5-6-7-11-6 1 5 6 7 11 6z" stroke="${GREEN}"/>
		<path d="M20 41c2-5 6-7 11-6-1 5-6 7-11 6z" stroke="${GREEN}"/>
		<path d="M20 30c-4.5-1.5-5.25-7.5-3-12l3 3 3-3c2.25 4.5 1.5 10.5-3 12z" stroke="${PINK}"/>
		<path d="M10 52h20" stroke="${BROWN}"/>`),
	// In full bloom: five round petals around an amber centre.
	thriving: S(`
		<path d="M20 52V22" stroke="${GREEN}"/>
		<path d="M20 44c-2-5-7-7-12-6 1 5 6 8 12 6z" stroke="${GREEN}"/>
		<path d="M20 36c2-5 7-7 12-6-1 5-6 8-12 6z" stroke="${GREEN}"/>
		${[-90, -18, 54, 126, 198].map((a) => {
			const x = (20 + 6.4 * Math.cos((a * Math.PI) / 180)).toFixed(2);
			const y = (14 + 6.4 * Math.sin((a * Math.PI) / 180)).toFixed(2);
			return `<circle cx="${x}" cy="${y}" r="3.6" stroke="${PINK}"/>`;
		}).join('')}
		<circle cx="20" cy="14" r="2.4" stroke="${AMBER}"/>
		<path d="M8 52h24" stroke="${BROWN}"/>`),
	// A simple wilted stem: hooked over, one drooping leaf, one fallen leaf.
	withered: S(`
		<path d="M18 52V35c0-6 4-10 9-9" stroke="${BROWN}"/>
		<path d="M27 26c3 1 4 4 3 8-3 0-5-3-3-8z" stroke="${BROWN}"/>
		<path d="M18 45c-2-3-5-4-8-3 1 3 5 4 8 3z" stroke="${BROWN}"/>
		<path d="M26 50c2-2 5-2 7 0-2 2-5 2-7 0z" stroke="${BROWN}"/>
		<path d="M10 52h20" stroke="${BROWN}"/>`),
	// A pruned plant: its top cut off flat and a side branch snipped.
	pruning: S(`
		<path d="M20 52V24" stroke="${GREEN}"/>
		<path d="M17.5 24h5" stroke="${GREEN}"/>
		<path d="M20 44c-2-5-7-7-12-6 1 5 6 8 12 6z" stroke="${GREEN}"/>
		<path d="M20 36l6-5" stroke="${GREEN}"/>
		<path d="M24.5 29.5l3 3" stroke="${GREEN}"/>
		<path d="M10 52h20" stroke="${BROWN}"/>`),
	// Two rocks, a big one and a small one, resting on the ground.
	stone: S(`
		<path d="M6 51c-1-6 2-12 8-14 5-1 9 1 11 5 1 3 1 6 0 9z" stroke="${GREY}"/>
		<path d="M24 51c0-4 3-7 6-7s5 3 5 7z" stroke="${GREY}"/>
		<path d="M10 44c1-2 2-3 4-3" stroke="${GREY}" stroke-width="1.6"/>
		<path d="M4 52h32" stroke="${BROWN}"/>`),
	// A small toolbox with a handle and a latch.
	toolbox: S(`
		<rect x="8" y="38" width="24" height="12" rx="2" stroke="${AMBER}"/>
		<path d="M15 38v-4h10v4" stroke="${AMBER}"/>
		<path d="M8 43h24" stroke="${AMBER}"/>
		<path d="M18 43v2.5h4V43" stroke="${AMBER}"/>
		<path d="M6 52h28" stroke="${BROWN}"/>`),
	// A grove: three pines of different heights.
	grove: S(`
		<path d="M10 28l-6 14h12z" stroke="${PINE}"/>
		<path d="M10 42v10" stroke="${BROWN}"/>
		<path d="M20 18l-7 20h14z" stroke="${PINE}"/>
		<path d="M20 38v14" stroke="${BROWN}"/>
		<path d="M31 30l-5.5 12h11z" stroke="${PINE}"/>
		<path d="M31 42v10" stroke="${BROWN}"/>
		<path d="M3 52h34" stroke="${BROWN}"/>`),
};

const toUrl = (svg: string) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\s*\n\s*/g, ' '));

/** A data: URL for a status's line-art icon, if there is one. */
export function lineArtUrl(id: string): string | null {
	const svg = LINE_ART[id];
	return svg ? toUrl(svg) : null;
}

const fitted = new Map<string, string>();
/** Smallest crop, in drawing units (the canvas is 54 tall; a sapling is 21, a thriving plant 48). */
const MIN_SIDE = 32;

/**
 * The same icon cropped closer to the drawing, in a square, for buttons: in the garden every
 * drawing stands on the bottom of the same 40 × 54 canvas (so a sapling is short next to a
 * grove), which leaves a short one tiny, with empty space above it, in a small button. The crop
 * is limited, so a sapling stays shorter than a thriving plant.
 */
export function lineArtFittedUrl(id: string): string | null {
	const svg = LINE_ART[id];
	if (!svg) return null;
	const cached = fitted.get(id);
	if (cached) return cached;
	let url = toUrl(svg);
	// Measure the drawing (getBBox needs it in the document; hidden, off-screen).
	const holder = document.body.createDiv();
	holder.setCssStyles({ position: 'absolute', left: '-9999px', top: '0', visibility: 'hidden' });
	try {
		const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
		const el = holder.appendChild(document.importNode(doc.documentElement, true)) as unknown as SVGSVGElement;
		const b = el.getBBox();
		if (b.width > 0 && b.height > 0) {
			// Half the stroke width around the paths, plus a little air. The square is at least
			// MIN_SIDE units, so short drawings are enlarged less than tall ones and keep some of
			// their difference in height; all stand on the same ground line at the bottom.
			const pad = 1.2 + 1;
			const side = Math.max(b.width, b.height, MIN_SIDE) + pad * 2;
			const x = b.x + b.width / 2 - side / 2;
			const y = b.y + b.height + pad - side;
			url = toUrl(svg.replace('viewBox="0 0 40 54"', `viewBox="${x.toFixed(2)} ${y.toFixed(2)} ${side.toFixed(2)} ${side.toFixed(2)}"`));
		}
	} catch {
		// Keep the uncropped icon.
	} finally {
		holder.remove();
	}
	fitted.set(id, url);
	return url;
}
