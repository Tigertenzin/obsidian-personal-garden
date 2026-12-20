// Settings and the default garden statuses.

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
	/** What the "Grow" action turns this status into (a status id), or "" when it doesn't grow. */
	growsInto: string;
	/** Label of the action that sets this status, e.g. "Wither". */
	verb: string;
	description: string;
	/** Draw notes with this status in the garden picture. They always show in the list. */
	showInGarden: boolean;
}

export interface WatchedFolder {
	folder: string;
	/** Status id given to notes in this folder that have none. */
	status: string;
}

export type Arrangement = 'random' | 'status' | 'folder' | 'modified' | 'created';
export type Tilt = 'isometric' | 'flat';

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
	/** How many notes the sidebar's "to tend" list shows. */
	sidebarTendCount: number;
	/** Show the current note's status in the status bar. */
	statusBar: boolean;
}

const ICONS = '09 - Utilities/obsidian stuff/garden icons/';

export const DEFAULT_STATUSES: GardenStatus[] = [
	{
		id: 'sapling', name: 'Sapling', tag: 'garden/Sapling🌱', emoji: '🌱', icon: ICONS + '1-sapling.png', scale: 1,
		growsInto: 'sprout', verb: 'Plant as sapling', showInGarden: true,
		description: 'A fledgling idea. Usually unlinked and/or with no content, just a title.',
	},
	{
		id: 'sprout', name: 'Sprout', tag: 'garden/Sprout🌷', emoji: '🌷', icon: ICONS + '2-sprout.png', scale: 1,
		growsInto: 'thriving', verb: 'Sprout', showInGarden: true,
		description: 'Almost ready: the idea is cohesive as it is, but it can be expanded upon.',
	},
	{
		id: 'thriving', name: 'Thriving', tag: 'garden/Thriving🌺', emoji: '🌺', icon: ICONS + '3-thriving.png', scale: 1,
		growsInto: '', verb: 'Bloom (thriving)', showInGarden: true,
		description: 'A blooming permanent note.',
	},
	{
		id: 'withered', name: 'Withered', tag: 'garden/Withered🥀', emoji: '🥀', icon: ICONS + '6-withered.png', scale: 1,
		growsInto: '', verb: 'Wither', showInGarden: true,
		description: 'Replaced with something else or no longer makes sense. Kept for the history of our thoughts.',
	},
	{
		id: 'pruning', name: 'Pruning', tag: 'garden/Pruning🔪', emoji: '🔪', icon: ICONS + '7-pruning.png', scale: 0.8,
		growsInto: 'thriving', verb: 'Mark for pruning', showInGarden: true,
		description: 'Needs condensing and revising.',
	},
	{
		id: 'stone', name: 'Stone', tag: 'garden/Stone🪨', emoji: '🪨', icon: ICONS + '4-stones.png', scale: 0.8,
		growsInto: '', verb: 'Turn to stone', showInGarden: true,
		description: 'Exported or extracted from other mediums (e.g. reading highlights). Growth is irrelevant.',
	},
	{
		id: 'toolbox', name: 'Toolbox', tag: 'garden/Toolbox🧰', emoji: '🧰', icon: ICONS + '5-toolbox.png', scale: 0.8,
		growsInto: '', verb: 'Put in the toolbox', showInGarden: true,
		description: 'Changes, but doesn’t "grow": how-tos and tools made or collected.',
	},
	{
		id: 'grove', name: 'Grove', tag: 'garden/Grove🦉', emoji: '🦉', icon: '', scale: 1,
		growsInto: '', verb: 'Make it a grove', showInGarden: false,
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
	sidebarTendCount: 8,
	statusBar: true,
};

/** Fills in anything missing from saved settings (new fields in later versions). */
export function withDefaults(saved: Partial<GardenSettings> | null | undefined): GardenSettings {
	const s: GardenSettings = { ...structuredClone(DEFAULT_SETTINGS), ...(saved ?? {}) };
	s.statuses = (s.statuses ?? []).map((st) => {
		const def = DEFAULT_STATUSES.find((d) => d.id === st.id);
		return { ...(def ?? blankStatus(st.id)), ...st };
	});
	return s;
}

export function blankStatus(id: string): GardenStatus {
	return {
		id, name: id, tag: 'garden/' + id, emoji: '🌿', icon: '', scale: 1, growsInto: '',
		verb: 'Set to ' + id, description: '', showInGarden: true,
	};
}
