// Built-in line-art icons, one per default status (original drawings for this plugin).
// Each is a 40 × 54 drawing standing on a ground line at the bottom, drawn with strokes only,
// so it reads as a little plant/object in the garden. Used when Settings → Icons is "Line art".

const S = (body: string) =>
	`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 54" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.4">${body}</svg>`;

const GREEN = '#5f9e46';
const TEAL = '#2f9c8c';
const PINK = '#d4568f';
const BROWN = '#8a5a32';
const STEEL = '#6f8496';
const GREY = '#878787';
const AMBER = '#c98a2b';
const PINE = '#2f7a52';

export const LINE_ART: Record<string, string> = {
	// A stem with two small leaves.
	sapling: S(`
		<path d="M12 52h16" stroke="${BROWN}"/>
		<path d="M20 52V38" stroke="${GREEN}"/>
		<path d="M20 42c-1-5-5-8-10-8 0 5 4 8 10 8z" stroke="${GREEN}"/>
		<path d="M20 39c1-5 5-8 10-8 0 5-4 8-10 8z" stroke="${GREEN}"/>`),
	// Taller, more leaves, and a closed bud.
	sprout: S(`
		<path d="M10 52h20" stroke="${BROWN}"/>
		<path d="M20 52V22" stroke="${TEAL}"/>
		<path d="M20 46c-2-5-6-7-11-6 1 5 6 7 11 6z" stroke="${TEAL}"/>
		<path d="M20 38c2-5 6-7 11-6-1 5-6 7-11 6z" stroke="${TEAL}"/>
		<path d="M20 22c-4-2-5-7-3-11l3 3 3-3c2 4 1 9-3 11z" stroke="${PINK}"/>`),
	// In full bloom: petals around a centre, leaves on the stem.
	thriving: S(`
		<path d="M8 52h24" stroke="${BROWN}"/>
		<path d="M20 52V24" stroke="${GREEN}"/>
		<path d="M20 44c-2-5-7-7-12-6 1 5 6 8 12 6z" stroke="${GREEN}"/>
		<path d="M20 36c2-5 7-7 12-6-1 5-6 8-12 6z" stroke="${GREEN}"/>
		<circle cx="20" cy="14" r="3" stroke="${AMBER}"/>
		<path d="M20 11c-3-3-3-8 0-9 3 1 3 6 0 9zM23 14c3-3 8-3 9 0-1 3-6 3-9 0zM20 17c3 3 3 8 0 9-3-1-3-6 0-9zM17 14c-3 3-8 3-9 0 1-3 6-3 9 0z" stroke="${PINK}"/>`),
	// A bent stem with its head hanging down and a fallen leaf.
	withered: S(`
		<path d="M10 52h20" stroke="${BROWN}"/>
		<path d="M18 52V30c0-6 4-10 9-9" stroke="${BROWN}"/>
		<path d="M27 21c3 1 4 4 3 8-3 0-5-3-3-8z" stroke="${BROWN}"/>
		<path d="M18 42c-2-3-5-4-8-3 1 3 5 4 8 3z" stroke="${BROWN}"/>
		<path d="M26 50c2-2 5-2 7 0-2 2-5 2-7 0z" stroke="${BROWN}"/>`),
	// Garden shears.
	pruning: S(`
		<path d="M10 52h20" stroke="${BROWN}"/>
		<path d="M16 34L28 8M24 34L12 8" stroke="${STEEL}"/>
		<circle cx="14" cy="40" r="5" stroke="${STEEL}"/>
		<circle cx="26" cy="40" r="5" stroke="${STEEL}"/>
		<circle cx="20" cy="22" r="1" stroke="${STEEL}"/>`),
	// A little cairn of stacked stones.
	stone: S(`
		<path d="M4 52h32" stroke="${BROWN}"/>
		<ellipse cx="20" cy="46" rx="12" ry="5" stroke="${GREY}"/>
		<ellipse cx="19" cy="36" rx="8.5" ry="4.2" stroke="${GREY}"/>
		<ellipse cx="20.5" cy="27.5" rx="5.5" ry="3.3" stroke="${GREY}"/>`),
	// A toolbox with a handle and a latch.
	toolbox: S(`
		<path d="M4 52h32" stroke="${BROWN}"/>
		<rect x="6" y="32" width="28" height="18" rx="2" stroke="${AMBER}"/>
		<path d="M14 32v-5h12v5" stroke="${AMBER}"/>
		<path d="M6 39h28" stroke="${AMBER}"/>
		<path d="M18 39v4h4v-4" stroke="${AMBER}"/>`),
	// A little grove: two trees.
	grove: S(`
		<path d="M3 52h34" stroke="${BROWN}"/>
		<path d="M13 52V36M27 52V30" stroke="${BROWN}"/>
		<path d="M13 14l-8 14h5l-6 9h18l-6-9h5z" stroke="${PINE}"/>
		<circle cx="27" cy="21" r="9" stroke="${GREEN}"/>`),
};

/** A data: URL for a status's line-art icon, if there is one. */
export function lineArtUrl(id: string): string | null {
	const svg = LINE_ART[id];
	return svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\s*\n\s*/g, ' ')) : null;
}
