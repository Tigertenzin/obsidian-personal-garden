// Small UI helpers shared by the views, modals and the code block.
import { App, Keymap, Menu, Notice, TFile, WorkspaceLeaf } from 'obsidian';
import type { GardenStatus } from './settings';
import type PersonalGardenPlugin from './main';
import { UNPLANTED } from './model';
import { statusActions } from './status';

/** The image URL for a status's icon, or null when it has none or the file is missing. */
export function iconUrl(app: App, status: GardenStatus | undefined): string | null {
	if (!status?.icon) return null;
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
): HTMLElement {
	const wrap = parent.createSpan({ cls: 'pg-icon ' + cls });
	wrap.style.setProperty('--pg-icon-size', `${size}px`);
	if (status === UNPLANTED || !status) {
		wrap.addClass('pg-icon-soil');
		wrap.createSpan({ cls: 'pg-soil' });
		return wrap;
	}
	const url = iconUrl(app, status);
	if (url) {
		wrap.createEl('img', { attr: { src: url, alt: status.name, draggable: 'false' } });
	} else {
		wrap.addClass('pg-icon-emoji');
		wrap.setText(status.emoji || '🌿');
	}
	return wrap;
}

/**
 * Opens a note from a garden view without replacing the view: in an existing note tab when
 * there is one, otherwise a new tab. Ctrl/Cmd-click always opens a new tab.
 */
export async function openNote(app: App, path: string, evt?: MouseEvent | KeyboardEvent, from?: WorkspaceLeaf): Promise<void> {
	const file = app.vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) return;
	let leaf: WorkspaceLeaf | null = null;
	if (evt && Keymap.isModEvent(evt)) {
		leaf = app.workspace.getLeaf(Keymap.isModEvent(evt));
	} else {
		const candidates = app.workspace.getLeavesOfType('markdown')
			.filter((l) => l !== from && l.getRoot() === app.workspace.rootSplit);
		// The most recently used note tab (activeTime is internal, but harmless if missing).
		const time = (l: WorkspaceLeaf) => (l as unknown as { activeTime?: number }).activeTime ?? 0;
		candidates.sort((a, b) => time(b) - time(a));
		leaf = candidates[0] ?? app.workspace.getLeaf('tab');
	}
	await leaf.openFile(file);
	await app.workspace.revealLeaf(leaf);
	app.workspace.setActiveLeaf(leaf, { focus: true });
}

/** Adds the status actions for a note to a menu (used by right-clicks everywhere). */
export function addStatusItems(menu: Menu, plugin: PersonalGardenPlugin, files: TFile[]): void {
	const index = plugin.index;
	const current = files.length === 1 ? index.statusOf(files[0]) : undefined;
	for (const action of statusActions(current, plugin.settings.statuses)) {
		if (files.length > 1 && action.kind === 'remove') continue;
		menu.addItem((item) => {
			item.setTitle(files.length > 1 ? `${action.label} (${files.length} notes)` : action.label)
				.setSection('personal-garden')
				.onClick(() => plugin.setStatusMany(files, action.status));
			if (action.kind === 'grow') item.setIcon('sprout');
			else if (action.kind === 'remove') item.setIcon('eraser');
		});
	}
	if (files.length > 1) {
		menu.addItem((item) => item.setTitle(`Remove garden status (${files.length} notes)`).setIcon('eraser')
			.setSection('personal-garden').onClick(() => plugin.setStatusMany(files, null)));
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
