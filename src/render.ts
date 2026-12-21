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
	const sprites: { note: GardenNote; el: HTMLElement; status: string; x: number; y: number; top: number; h: number }[] = [];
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
		sprites.push({ note, el: a, status: statusName, x: cell.x + layout.tileW / 2, y: top + h * 0.6, top, h });
	});

	// Touch only: a ring on the ground under the picked plant, so it's clear which one a tap picked.
	const ring = field.createDiv({ cls: 'pg-pick' });
	const tip = field.createDiv({ cls: 'pg-tip' });
	const tipName = tip.createDiv({ cls: 'pg-tip-name' });
	const tipMeta = tip.createDiv({ cls: 'pg-tip-meta' });
	// Touch only: the first tap on a plant shows its name, a second tap (or a tap on this) opens it.
	tip.createDiv({ cls: 'pg-tip-hint', text: 'Tap again to open' });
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
			ring.removeClass('is-shown');
			return;
		}
		const sp = sprites[i];
		sp.el.addClass('is-hover');
		const rw = Math.max(26, sp.h * 1.5);
		ring.style.width = `${rw}px`;
		ring.style.height = `${rw * 0.5}px`;
		ring.style.left = `${sp.x}px`;
		ring.style.top = `${sp.top + sp.h}px`;
		ring.style.zIndex = String(Number(sp.el.style.zIndex) - 1);
		ring.addClass('is-shown');
		tipName.setText(sp.note.name);
		tipMeta.setText(`${sp.status}${sp.note.folder ? ' · ' + sp.note.folder : ''}`);
		// Above the plant, or below it when there's more room there, kept inside the visible box
		// (the field's container clips it, and the field may be bigger than it when zoomed in).
		const fr = field.getBoundingClientRect();
		const k = field.offsetWidth / (fr.width || 1);
		const vr = (field.parentElement ?? field).getBoundingClientRect();
		const vis = {
			top: (vr.top - fr.top) * k, bottom: (vr.bottom - fr.top) * k,
			left: (vr.left - fr.left) * k, right: (vr.right - fr.left) * k,
		};
		const tw = tip.offsetWidth, th = tip.offsetHeight;
		// The picked plant is drawn 1.35 times its size from its base, so it reaches above its box.
		const plantTop = sp.top - sp.h * 0.35;
		const plantBottom = sp.top + sp.h + 4;
		const roomAbove = plantTop - vis.top, roomBelow = vis.bottom - plantBottom;
		const below = roomAbove < th + 6 && roomBelow > roomAbove;
		tip.toggleClass('is-below', below);
		const half = tw / 2 + 4;
		tip.style.left = `${Math.max(vis.left + half, Math.min(sp.x, vis.right - half))}px`;
		tip.style.top = below ? `${plantBottom + 4}px` : `${plantTop - 4}px`;
		tip.addClass('is-shown');
		// Page preview (Ctrl/Cmd-hover by default), like links in notes. Not for taps.
		if (evt && !touch) {
			app.workspace.trigger('hover-link', {
				event: evt, source: o.hoverSource, hoverParent: o.hoverParent, targetEl: sp.el, linktext: sp.note.path,
			});
		}
	};

	// Whether the last pointer was a finger (or pen): taps then pick a plant first, and open it on a
	// second tap. A mouse or trackpad keeps hover and click-to-open.
	let touch = false;
	// Taps are read from the finger going down and up (not `click`, which a mobile app may never
	// get after a touch); a click the browser still sends after a handled tap is ignored.
	let down: { x: number; y: number; t: number } | null = null;
	let tappedAt = 0;
	field.addEventListener('pointerdown', (evt) => {
		touch = evt.pointerType !== 'mouse';
		field.toggleClass('is-touch', touch);
		down = touch ? { x: evt.clientX, y: evt.clientY, t: Date.now() } : null;
	});
	field.addEventListener('pointercancel', () => { down = null; });
	field.addEventListener('pointerup', (evt) => {
		if (!down || evt.pointerType === 'mouse') return;
		const still = Math.hypot(evt.clientX - down.x, evt.clientY - down.y) < 10 && Date.now() - down.t < 600;
		down = null;
		if (!still) return;
		tappedAt = Date.now();
		tap(evt);
	});
	const open = (i: number, evt: MouseEvent) => {
		evt.preventDefault();
		void openNote(app, sprites[i].note.path, evt);
	};
	/** A tap: on the shown plant's name, or the shown plant again, opens it; elsewhere picks a plant. */
	const tap = (evt: MouseEvent) => {
		if (hovered >= 0 && tip.contains(evt.target as Node)) return open(hovered, evt);
		const i = pick(evt);
		if (i >= 0 && i === hovered) return open(i, evt);
		setHover(i);
	};

	let frame = 0;
	field.addEventListener('pointermove', (evt) => {
		// A finger moving is a scroll or pinch, not hovering.
		if (evt.pointerType !== 'mouse') return;
		touch = false;
		field.removeClass('is-touch');
		if (frame) return;
		frame = window.requestAnimationFrame(() => {
			frame = 0;
			setHover(pick(evt), evt);
		});
	});
	// A lifted finger "leaves" too; the picked plant stays shown until the next tap.
	field.addEventListener('pointerleave', (evt) => {
		if (evt.pointerType === 'mouse') setHover(-1);
	});
	field.addEventListener('click', (evt) => {
		if (touch) {
			// Already handled as a tap on pointerup.
			if (Date.now() - tappedAt < 800) evt.preventDefault();
			return;
		}
		const i = pick(evt);
		if (i >= 0) open(i, evt);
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
