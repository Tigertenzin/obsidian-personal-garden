// Small UI helpers shared by the views, modals and the code block.
import { App, Keymap, Menu, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import type { GardenStatus, IconStyle } from './settings';
import { lineArtFittedUrl, lineArtUrl } from './lineArt';
import type PersonalGardenPlugin from './main';
import { UNPLANTED } from './model';
import { statusActions } from './status';

let iconStyle: IconStyle = 'images';
let unplantedEmoji = '🌰';
/** Which icons to draw (set from the settings by the plugin). */
export function setIconStyle(style: IconStyle, unplanted: string): void {
	iconStyle = style;
	unplantedEmoji = unplanted || '🌰';
}

/**
 * The image URL for a status's icon: the built-in line art when that style is on (and the status
 * has one), otherwise its vault image; null when there's neither (its emoji is used).
 */
export function iconUrl(app: App, status: GardenStatus | undefined, fit = false): string | null {
	if (!status || iconStyle === 'emoji') return null;
	if (iconStyle === 'lineArt') {
		const art = fit ? lineArtFittedUrl(status.id) : lineArtUrl(status.id);
		if (art) return art;
	}
	if (!status.icon) return null;
	const f = app.vault.getAbstractFileByPath(status.icon);
	return f instanceof TFile ? app.vault.getResourcePath(f) : null;
}

/**
 * Draws a status icon: the status's image (pixelated, so pixel art stays crisp), its emoji when
 * there is no image, or a little mound of soil for unplanted notes.
 */
export function statusIcon(
	app: App,
	parent: HTMLElement,
	status: GardenStatus | undefined | typeof UNPLANTED,
	size: number,
	cls = '',
	/** Crop line art to the drawing (for buttons), instead of standing it on the garden's ground. */
	fit = false,
): HTMLElement {
	const wrap = parent.createSpan({ cls: 'pg-icon ' + cls });
	wrap.style.setProperty('--pg-icon-size', `${size}px`);
	if (status === UNPLANTED || !status) {
		// Unplanted: line-art seed in soil, the unplanted emoji, or a little CSS mound of soil.
		const art = iconStyle === 'lineArt' ? (fit ? lineArtFittedUrl(UNPLANTED) : lineArtUrl(UNPLANTED)) : null;
		if (art) wrap.createEl('img', { attr: { src: art, alt: 'Unplanted', draggable: 'false' } });
		else if (iconStyle === 'emoji') {
			wrap.addClass('pg-icon-emoji');
			wrap.setText(unplantedEmoji);
		} else {
			wrap.addClass('pg-icon-soil');
			wrap.createSpan({ cls: 'pg-soil' });
		}
		return wrap;
	}
	const url = iconUrl(app, status, fit);
	if (url) {
		wrap.createEl('img', { attr: { src: url, alt: status.name, draggable: 'false' } });
	} else {
		wrap.addClass('pg-icon-emoji');
		wrap.setText(status.emoji || '🌿');
	}
	return wrap;
}

/**
 * Opens a note from the garden, its list or sidebar: always in a new tab, so no other tab (a
 * pinned homepage, the garden itself) is ever replaced. If the note is already open in a tab,
 * that tab is shown instead of opening it twice. Ctrl/Cmd-click follows Obsidian's usual rules
 * (new tab, or split/window with the extra modifiers).
 */
export async function openNote(app: App, path: string, evt?: MouseEvent | KeyboardEvent): Promise<void> {
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;
	let leaf: WorkspaceLeaf | null = null;
	if (evt && Keymap.isModEvent(evt)) {
		leaf = app.workspace.getLeaf(Keymap.isModEvent(evt));
	} else {
		leaf = app.workspace.getLeavesOfType('markdown')
			.find((l) => l.getRoot() === app.workspace.rootSplit && (l.view as { file?: TFile | null }).file === file) ?? null;
		if (leaf) {
			await app.workspace.revealLeaf(leaf);
			app.workspace.setActiveLeaf(leaf, { focus: true });
			return;
		}
		leaf = app.workspace.getLeaf('tab');
	}
	await leaf.openFile(file);
	await app.workspace.revealLeaf(leaf);
	app.workspace.setActiveLeaf(leaf, { focus: true });
}

/**
 * Adds the change-status list to a menu (right-clicks everywhere): the same order as the
 * change-status command, current status checked, next stages tagged.
 */
export function addStatusItems(menu: Menu, plugin: PersonalGardenPlugin, files: TFile[]): void {
	const single = files.length === 1;
	const current = single ? plugin.index.statusOf(files[0]) : undefined;
	const actions = single
		? statusActions(current, plugin.settings.statuses, plugin.index.plantStatusFor(files[0]))
		: statusActions(undefined, plugin.settings.statuses).map((a) => ({ ...a, kind: 'other' as const, hint: undefined }));
	if (!single) actions.push({ label: 'Remove garden status', status: null, kind: 'remove' });
	for (const action of actions) {
		menu.addItem((item) => {
			let title = action.label;
			if (action.kind === 'next') title += `  · ${action.hint}`;
			if (!single) title += ` (${files.length} notes)`;
			item.setTitle(title).setSection('personal-garden');
			if (action.kind === 'current') item.setChecked(true).setDisabled(true);
			else item.onClick(() => plugin.setStatusMany(files, action.status));
			if (action.kind === 'next') item.setIcon('sprout');
			else if (action.kind === 'remove') item.setIcon('eraser');
		});
	}
}

export function relativeTime(ms: number): string {
	const diff = Date.now() - ms;
	const day = 86400000;
	if (diff < 60000) return 'just now';
	if (diff < 3600000) return `${Math.floor(diff / 60000)} min ago`;
	if (diff < day) return `${Math.floor(diff / 3600000)} h ago`;
	if (diff < 2 * day) return 'yesterday';
	if (diff < 30 * day) return `${Math.floor(diff / day)} days ago`;
	if (diff < 365 * day) return `${Math.floor(diff / (30 * day))} mo ago`;
	const y = Math.floor(diff / (365 * day));
	return `${y} yr${y > 1 ? 's' : ''} ago`;
}

export function notice(msg: string): void {
	new Notice(msg, 4000);
}
