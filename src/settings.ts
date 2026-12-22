// Settings and the default garden statuses.
import type { GardenFilter, SortKey } from './model';
import { normalizeFilter } from './model';

export interface GardenStatus {
	/** Stable id, used in settings and code (e.g. "sapling"). */
	id: string;
	/** Display name (e.g. "Sapling"). */
	name: string;
	/** The tag written to a note's frontmatter, without "#" (e.g. "garden/Sapling🌱"). */
	tag: string;
	/** Short emoji, used when no image is set or it can't be found. */
	emoji: string;
	/** Vault path of the image drawn in the garden (pixel art works well). */
	icon: string;
	/** Relative size of the sprite in the garden (1 = normal). */
	scale: number;
	/** The statuses the "Grow" action can move this one to (status ids, first = the usual next stage). Empty = doesn't grow. */
	growsInto: string[];
	/** What moving on from this status is called in menus, e.g. "Grow", "Revise", "Revive". */
	growLabel: string;
	/** Label of the action that sets this status, e.g. "Wither". */
	verb: string;
	description: string;
	/** Draw notes with this status in the garden picture. They always show in the list. */
	showInGarden: boolean;
}

export type GroupBy = 'none' | 'status' | 'folder';

/** The garden page's filters and view, remembered between sessions. */
export interface GardenPageState {
	filter: GardenFilter;
	/** Hide notes that don't match (instead of dimming them). */
	hideOthers: boolean;
	sort: SortKey;
	desc: boolean;
	groupBy: GroupBy;
	/** Zoom on top of the size that fits the garden box (1 = fit). */
	zoom: number;
	/** Which control rows are unfolded (Display is folded by default; Filter and Sort open). */
	open: { display: boolean; filter: boolean; sort: boolean };
}

export const DEFAULT_PAGE_STATE: GardenPageState = {
	filter: { query: '', statuses: [], folders: [], tags: [] },
	hideOthers: false,
	sort: 'modified',
	desc: true,
	groupBy: 'none',
	zoom: 1,
	open: { display: false, filter: true, sort: true },
};

export interface WatchedFolder {
	folder: string;
	/** Status id given to notes in this folder that have none. */
	status: string;
}

export type Arrangement = 'random' | 'status' | 'folder' | 'modified' | 'created';
/** isometric: a wide, low diamond; flat: a square grid turned 45°; square: a plain grid. */
export type Tilt = 'isometric' | 'flat' | 'square';
/** images: each status's own image (or emoji); lineArt: the built-in line drawings; emoji: each status's emoji. */
export type IconStyle = 'images' | 'lineArt' | 'emoji';

export interface GardenSettings {
	statuses: GardenStatus[];
	watchedFolders: WatchedFolder[];
	/** Give new notes in watched folders their folder's status automatically. */
	autoPlant: boolean;
	/** How long to wait after a note is created before planting it, so templates can finish. */
	autoPlantDelayMs: number;
	/** Notes with any of these tags (without "#") are left out of the garden, lists and checks. */
	excludedTags: string[];
	/** Notes in these folders (and their subfolders) are left out of the garden, lists and checks. */
	excludedFolders: string[];
	arrangement: Arrangement;
	tilt: Tilt;
	/** Show notes in watched folders that have no status as bare soil in the garden. */
	showUnplanted: boolean;
	/** Draw a checkered grass ground under the garden. */
	showGround: boolean;
	iconStyle: IconStyle;
	/** Room between plants: tile width = icon size × spacing. */
	spacing: number;
	/** The garden page's filters and view. Kept per device, not in the synced settings file. */
	page: GardenPageState;
	/** Emoji for notes in watched folders without a status, when Icons is "Emoji". */
	unplantedEmoji: string;
	/** How many notes the sidebar's "to tend" list shows. */
	sidebarTendCount: number;
	/** Show the current note's status in the status bar. */
	statusBar: boolean;
}

const ICONS = '09 - Utilities/obsidian stuff/garden icons/';

export const DEFAULT_STATUSES: GardenStatus[] = [
	{
		id: 'sapling', name: 'Sapling', tag: 'garden/Sapling🌱', emoji: '🌱', icon: ICONS + '1-sapling.png', scale: 1,
		growsInto: ['sprout'], growLabel: 'Grow', verb: 'Plant as sapling', showInGarden: true,
		description: 'A fledgling idea. Usually unlinked and/or with no content, just a title.',
	},
	{
		id: 'sprout', name: 'Sprout', tag: 'garden/Sprout🌷', emoji: '🌷', icon: ICONS + '2-sprout.png', scale: 1,
		growsInto: ['thriving'], growLabel: 'Grow', verb: 'Sprout', showInGarden: true,
		description: 'Almost ready: the idea is cohesive as it is, but it can be expanded upon.',
	},
	{
		id: 'thriving', name: 'Thriving', tag: 'garden/Thriving🌺', emoji: '🌺', icon: ICONS + '3-thriving.png', scale: 1,
		growsInto: [], growLabel: 'Grow', verb: 'Bloom (thriving)', showInGarden: true,
		description: 'A blooming permanent note.',
	},
	{
		id: 'withered', name: 'Withered', tag: 'garden/Withered🥀', emoji: '🥀', icon: ICONS + '6-withered.png', scale: 1,
		growsInto: ['sapling', 'pruning'], growLabel: 'Revive', verb: 'Wither', showInGarden: true,
		description: 'Replaced with something else or no longer makes sense. Kept for the history of our thoughts.',
	},
	{
		id: 'pruning', name: 'Pruning', tag: 'garden/Pruning🔪', emoji: '🔪', icon: ICONS + '7-pruning.png', scale: 0.8,
		growsInto: ['sapling', 'sprout', 'thriving'], growLabel: 'Revise', verb: 'Mark for pruning', showInGarden: true,
		description: 'Needs condensing and revising.',
	},
	{
		id: 'stone', name: 'Stone', tag: 'garden/Stone🪨', emoji: '🪨', icon: ICONS + '4-stones.png', scale: 0.8,
		growsInto: [], growLabel: 'Grow', verb: 'Turn to stone', showInGarden: true,
		description: 'Exported or extracted from other mediums (e.g. reading highlights). Growth is irrelevant.',
	},
	{
		id: 'toolbox', name: 'Toolbox', tag: 'garden/Toolbox🧰', emoji: '🧰', icon: ICONS + '5-toolbox.png', scale: 0.8,
		growsInto: [], growLabel: 'Grow', verb: 'Put in the toolbox', showInGarden: true,
		description: 'Changes, but doesn’t "grow": how-tos and tools made or collected.',
	},
	{
		id: 'grove', name: 'Grove', tag: 'garden/Grove🦉', emoji: '🦉', icon: '', scale: 1,
		growsInto: [], growLabel: 'Grow', verb: 'Make it a grove', showInGarden: false,
		description: 'Spaces that collate notes from broad ranges, for overviews and navigation.',
	},
];

export const DEFAULT_SETTINGS: GardenSettings = {
	statuses: DEFAULT_STATUSES,
	watchedFolders: [
		{ folder: '07 - Reading', status: 'sapling' },
		{ folder: '81 - Quick Note Capture', status: 'sapling' },
	],
	autoPlant: true,
	autoPlantDelayMs: 2500,
	excludedTags: ['dashboard'],
	excludedFolders: ['10 - templates', 'Templates'],
	arrangement: 'random',
	tilt: 'isometric',
	showUnplanted: false,
	showGround: false,
	iconStyle: 'images',
	spacing: 1,
	page: DEFAULT_PAGE_STATE,
	unplantedEmoji: '🌰',
	sidebarTendCount: 10,
	statusBar: true,
};

/** "Grows into" defaults of 0.1.0, when it was a single status. */
const OLD_GROWS_INTO: Record<string, string> = { sapling: 'sprout', sprout: 'thriving', pruning: 'thriving' };

/** Fills in anything missing from saved settings (new fields in later versions). */
export function withDefaults(saved: Partial<GardenSettings> | null | undefined): GardenSettings {
	const s: GardenSettings = { ...structuredClone(DEFAULT_SETTINGS), ...(saved ?? {}) };
	s.statuses = (s.statuses ?? []).map((st) => {
		const def = DEFAULT_STATUSES.find((d) => d.id === st.id);
		const merged = { ...(def ?? blankStatus(st.id)), ...st };
		// 0.1.0 stored a single status id. A value left at 0.1.0's default takes the new default.
		const g = merged.growsInto as unknown;
		if (typeof g === 'string') {
			merged.growsInto = def && g === (OLD_GROWS_INTO[st.id] ?? '') ? [...def.growsInto] : g ? [g] : [];
		} else if (!Array.isArray(g)) merged.growsInto = [];
		return merged;
	});
	s.page = normalizePageState(s.page);
	// 0.2.1: the list loads more on demand, 10 at a time; a count left at the old default (8) takes the new one.
	if (s.sidebarTendCount === 8) s.sidebarTendCount = 10;
	if (!['isometric', 'flat', 'square'].includes(s.tilt)) s.tilt = 'isometric';
	return s;
}

/**
 * Fills in a saved garden page state. Since 0.1.12 it's kept per device (see main.ts); before, it
 * was in the synced settings, which is where a device without its own copy yet starts from.
 */
export function normalizePageState(saved: unknown): GardenPageState {
	const raw = (saved && typeof saved === 'object' ? saved : {}) as Partial<GardenPageState> & Record<string, unknown>;
	const page: GardenPageState = { ...structuredClone(DEFAULT_PAGE_STATE), ...raw };
	page.filter = normalizeFilter(page.filter);
	page.open = { ...DEFAULT_PAGE_STATE.open, ...(raw.open ?? {}) };
	// Left over from 0.1.8–0.1.9's floating panel and the unreleased Display fold.
	const old = page as unknown as Record<string, unknown>;
	for (const k of ['panelOpen', 'sections', 'panelCollapsed', 'displayOpen']) delete old[k];
	return page;
}

export function blankStatus(id: string): GardenStatus {
	return {
		id, name: id, tag: 'garden/' + id, emoji: '🌿', icon: '', scale: 1, growsInto: [], growLabel: 'Grow',
		verb: 'Set to ' + id, description: '', showInGarden: true,
	};
}
