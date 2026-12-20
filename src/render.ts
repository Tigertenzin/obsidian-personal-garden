// Draws the garden: one sprite per note on a diamond of ground tiles.
import { Menu, setTooltip, TFile } from 'obsidian';
import type PersonalGardenPlugin from './main';
import type { Arrangement, Tilt } from './settings';
import { arrange, diamondLayout, GardenNote, UNPLANTED } from './model';
import { addStatusItems, openNote, statusIcon } from './ui';

export interface GardenDrawOptions {
	/** Notes to draw (already limited to the ones that should be in the picture). */
	notes: GardenNote[];
	/** Paths drawn at full strength; the rest are dimmed. null = all. */
	highlight: Set<string> | null;
	arrangement: Arrangement;
	tilt: Tilt;
	seed: number;
	/** Tile width in px. */
	tileW: number;
	/** Source id for hover previews (the view type). */
	hoverSource: string;
	hoverParent: unknown;
}

const PAD_TOP = 1.4; // room above the top tile for the tallest sprite, in tile widths

/** Renders the garden into `el` (emptied first). Returns the drawn element. */
export function drawGarden(plugin: PersonalGardenPlugin, el: HTMLElement, o: GardenDrawOptions): HTMLElement {
	el.empty();
	const app = plugin.app;
	const statuses = plugin.settings.statuses;
	const ordered = arrange(o.notes, o.arrangement, statuses, o.seed);
	const aspect = o.tilt === 'flat' ? 1 : 0.5;
	const layout = diamondLayout(ordered.length, o.tileW, aspect);
	const padTop = Math.round(o.tileW * PAD_TOP);

	const field = el.createDiv({ cls: 'pg-field' + (o.tilt === 'flat' ? ' is-flat' : ' is-iso') });
	field.style.width = `${layout.width}px`;
	field.style.height = `${layout.height + padTop}px`;
	field.style.setProperty('--pg-tile-w', `${layout.tileW}px`);
	field.style.setProperty('--pg-tile-h', `${layout.tileH}px`);

	// Ground first (all tiles), then sprites, so sprites always sit on top of the ground.
	const ground = field.createDiv({ cls: 'pg-ground' });
	for (const cell of layout.cells) {
		const t = ground.createDiv({ cls: 'pg-tile' + ((cell.row + cell.col) % 2 ? ' is-alt' : '') });
		t.style.left = `${cell.x}px`;
		t.style.top = `${cell.y + padTop}px`;
	}

	const spriteH = o.tileW * 1.0;
	ordered.forEach((note, i) => {
		const cell = layout.cells[i];
		const status = note.status === UNPLANTED ? UNPLANTED : plugin.index.statusById(note.status);
		const a = field.createEl('a', { cls: 'pg-sprite', attr: { 'data-path': note.path, 'data-status': note.status } });
		const scale = status === UNPLANTED ? 0.55 : (status?.scale ?? 1);
		const h = Math.max(6, Math.round(spriteH * scale));
		a.style.left = `${cell.x}px`;
		a.style.width = `${layout.tileW}px`;
		a.style.height = `${h}px`;
		// The sprite's base sits a little below the tile's centre, so it looks planted in it.
		a.style.top = `${cell.y + padTop + layout.tileH * 0.62 - h}px`;
		a.style.zIndex = String(10 + cell.row + cell.col);
		if (o.highlight && !o.highlight.has(note.path)) a.addClass('is-dim');
		statusIcon(app, a, status, h, 'pg-sprite-icon');
		const statusName = status === UNPLANTED ? 'Unplanted' : (status?.name ?? note.status);
		setTooltip(a, `${note.name}\n${statusName}${note.folder ? ' · ' + note.folder : ''}`, { placement: 'top', delay: 150 });

		a.addEventListener('click', (evt) => {
			evt.preventDefault();
			void openNote(app, note.path, evt);
		});
		a.addEventListener('auxclick', (evt) => {
			if (evt.button === 1) {
				evt.preventDefault();
				const f = app.vault.getAbstractFileByPath(note.path);
				if (f instanceof TFile) void app.workspace.getLeaf('tab').openFile(f);
			}
		});
		a.addEventListener('mouseover', (evt) => {
			app.workspace.trigger('hover-link', {
				event: evt, source: o.hoverSource, hoverParent: o.hoverParent, targetEl: a, linktext: note.path,
			});
		});
		a.addEventListener('contextmenu', (evt) => {
			evt.preventDefault();
			const f = app.vault.getAbstractFileByPath(note.path);
			if (!(f instanceof TFile)) return;
			const menu = new Menu();
			menu.addItem((it) => it.setTitle('Open in new tab').setIcon('file-plus')
				.onClick(() => app.workspace.getLeaf('tab').openFile(f)));
			menu.addSeparator();
			addStatusItems(menu, plugin, [f]);
			menu.showAtMouseEvent(evt);
		});
	});
	return field;
}

/** A tile width that fits `count` notes in `width` px, between min and max. */
export function fitTileWidth(count: number, width: number, min = 14, max = 44): number {
	const side = Math.max(1, Math.ceil(Math.sqrt(Math.max(count, 1))));
	return Math.max(min, Math.min(max, Math.floor((width - 32) / side)));
}
