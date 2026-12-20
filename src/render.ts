// Draws the garden: one sprite per note on a diamond of ground tiles.
import { Menu, TFile } from 'obsidian';
import type PersonalGardenPlugin from './main';
import type { Arrangement, Tilt } from './settings';
import { arrange, gardenLayout, GardenNote, nearestPoint, SPRITE_HEADROOM, UNPLANTED } from './model';
import { addStatusItems, openNote, statusIcon } from './ui';

export interface GardenDrawOptions {
	/** Notes to draw (already limited to the ones that should be in the picture). */
	notes: GardenNote[];
	/** Paths drawn at full strength; the rest are dimmed. null = all. */
	highlight: Set<string> | null;
	arrangement: Arrangement;
	tilt: Tilt;
	seed: number;
	/** Icon (sprite) size in px. */
	iconSize: number;
	/** Tile width = icon size × spacing. */
	spacing: number;
	/** Draw the grass ground tiles. */
	ground: boolean;
	/** Source id for hover previews (the view type). */
	hoverSource: string;
	hoverParent: unknown;
}


/** Renders the garden into `el` (emptied first). Returns the drawn element. */
export function drawGarden(plugin: PersonalGardenPlugin, el: HTMLElement, o: GardenDrawOptions): HTMLElement {
	el.empty();
	const app = plugin.app;
	const statuses = plugin.settings.statuses;
	const ordered = arrange(o.notes, o.arrangement, statuses, o.seed);
	const tileW = Math.max(4, o.iconSize * o.spacing);
	const layout = gardenLayout(ordered.length, tileW, o.tilt);
	const padTop = Math.round(o.iconSize * SPRITE_HEADROOM);
	// Where a sprite's base sits in its tile: just below the centre of a diamond, near the bottom of a square.
	const baseAt = o.tilt === 'square' ? 0.82 : 0.62;

	const field = el.createDiv({ cls: 'pg-field is-' + o.tilt });
	field.style.width = `${layout.width}px`;
	field.style.height = `${layout.height + padTop}px`;
	field.style.setProperty('--pg-tile-w', `${layout.tileW}px`);
	field.style.setProperty('--pg-tile-h', `${layout.tileH}px`);

	// Optional grass ground (Settings → Garden → Grass ground), under the sprites.
	if (o.ground) {
		const ground = field.createDiv({ cls: 'pg-ground' });
		for (const cell of layout.cells) {
			const t = ground.createDiv({ cls: 'pg-tile' + ((cell.row + cell.col) % 2 ? ' is-alt' : '') + (o.tilt === 'square' ? ' is-square' : '') });
			t.style.left = `${cell.x}px`;
			t.style.top = `${cell.y + padTop}px`;
		}
	}

	// Sprites never take the pointer themselves: their boxes overlap a lot (rows are a quarter of
	// a tile apart), so the box on top often wasn't the plant under the cursor. Instead the field
	// finds the sprite whose visible centre is nearest the pointer, which gives every point
	// exactly one note, with no gaps or flicker, in any direction (and works for taps too).
	const spriteH = o.iconSize;
	const sprites: { note: GardenNote; el: HTMLElement; status: string; x: number; y: number; top: number }[] = [];
	ordered.forEach((note, i) => {
		const cell = layout.cells[i];
		const status = note.status === UNPLANTED ? UNPLANTED : plugin.index.statusById(note.status);
		const a = field.createDiv({ cls: 'pg-sprite', attr: { 'data-path': note.path, 'data-status': note.status } });
		const scale = status === UNPLANTED ? 0.55 : (status?.scale ?? 1);
		const h = Math.max(6, Math.round(spriteH * scale));
		// The sprite's base sits a little below its cell's centre, so it looks planted.
		const top = cell.y + padTop + layout.tileH * baseAt - h;
		a.style.left = `${cell.x}px`;
		a.style.width = `${layout.tileW}px`;
		a.style.height = `${h}px`;
		a.style.top = `${top}px`;
		a.style.zIndex = String(10 + cell.row + cell.col);
		if (o.highlight && !o.highlight.has(note.path)) a.addClass('is-dim');
		statusIcon(app, a, status, h, 'pg-sprite-icon');
		const statusName = status === UNPLANTED ? 'Unplanted' : (status?.name ?? note.status);
		// Hit point: the middle of the drawn plant (most icons are drawn in their lower part).
		sprites.push({ note, el: a, status: statusName, x: cell.x + layout.tileW / 2, y: top + h * 0.6, top });
	});

	const tip = field.createDiv({ cls: 'pg-tip' });
	const tipName = tip.createDiv({ cls: 'pg-tip-name' });
	const tipMeta = tip.createDiv({ cls: 'pg-tip-meta' });
	const reach = Math.max(layout.tileW * 0.75, o.iconSize * 0.5, 12);
	let hovered = -1;

	const pick = (evt: MouseEvent): number => {
		// Field coordinates, also while it's scaled by a zoom gesture (transform).
		const r = field.getBoundingClientRect();
		const k = field.offsetWidth / (r.width || 1);
		return nearestPoint(sprites, (evt.clientX - r.left) * k, (evt.clientY - r.top) * k, reach);
	};
	const setHover = (i: number, evt?: MouseEvent) => {
		if (i === hovered) return;
		if (hovered >= 0) sprites[hovered].el.removeClass('is-hover');
		hovered = i;
		field.toggleClass('is-pointing', i >= 0);
		if (i < 0) {
			tip.removeClass('is-shown');
			return;
		}
		const sp = sprites[i];
		sp.el.addClass('is-hover');
		tipName.setText(sp.note.name);
		tipMeta.setText(`${sp.status}${sp.note.folder ? ' · ' + sp.note.folder : ''}`);
		// Above the plant, or below it near the top edge (where it would be cut off), and kept inside the field sideways.
		const below = sp.top < 44;
		tip.toggleClass('is-below', below);
		tip.style.left = `${Math.min(Math.max(sp.x, 90), Math.max(90, layout.width - 90))}px`;
		tip.style.top = below ? `${sp.top + (sp.y - sp.top) * 2 + 6}px` : `${sp.top - 4}px`;
		tip.addClass('is-shown');
		// Page preview (Ctrl/Cmd-hover by default), like links in notes.
		if (evt) {
			app.workspace.trigger('hover-link', {
				event: evt, source: o.hoverSource, hoverParent: o.hoverParent, targetEl: sp.el, linktext: sp.note.path,
			});
		}
	};

	let frame = 0;
	field.addEventListener('pointermove', (evt) => {
		if (frame) return;
		frame = window.requestAnimationFrame(() => {
			frame = 0;
			setHover(pick(evt), evt);
		});
	});
	field.addEventListener('pointerleave', () => setHover(-1));
	field.addEventListener('click', (evt) => {
		const i = pick(evt);
		if (i < 0) return;
		evt.preventDefault();
		void openNote(app, sprites[i].note.path, evt);
	});
	field.addEventListener('auxclick', (evt) => {
		const i = pick(evt);
		if (i < 0 || evt.button !== 1) return;
		evt.preventDefault();
		const f = app.vault.getAbstractFileByPath(sprites[i].note.path);
		if (f instanceof TFile) void app.workspace.getLeaf('tab').openFile(f);
	});
	field.addEventListener('contextmenu', (evt) => {
		const i = pick(evt);
		if (i < 0) return;
		evt.preventDefault();
		const f = app.vault.getAbstractFileByPath(sprites[i].note.path);
		if (!(f instanceof TFile)) return;
		const menu = new Menu();
		menu.addItem((it) => it.setTitle('Open in new tab').setIcon('file-plus')
			.onClick(() => app.workspace.getLeaf('tab').openFile(f)));
		menu.addSeparator();
		addStatusItems(menu, plugin, [f]);
		menu.showAtMouseEvent(evt);
	});
	return field;
}
