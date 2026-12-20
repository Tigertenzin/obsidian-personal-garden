// The ```garden``` code block: a small garden picture inside any note.
//
//   ```garden
//   status: sapling, sprout      (status ids or names; default: every status drawn in the garden)
//   folder: 07 - Reading         (default: everywhere)
//   tag: review                  (default: any)
//   arrange: status              (random | status | folder | modified | created)
//   size: 20                     (tile width in px; default: fit the note's width)
//   legend: false                (hide the counts under the picture)
//   ```
import { debounce, MarkdownRenderChild } from 'obsidian';
import type PersonalGardenPlugin from './main';
import { countByStatus, EMPTY_FILTER, fitIconSize, GardenFilter, matchesFilter } from './model';
import { parseBlock } from './blockOptions';
import { drawGarden } from './render';
import { statusIcon } from './ui';

export class GardenBlock extends MarkdownRenderChild {
	private readonly seed = Math.floor(Math.random() * 1e9);
	private readonly rerender = debounce(() => this.render(), 500, true);

	constructor(el: HTMLElement, private plugin: PersonalGardenPlugin, private source: string) {
		super(el);
	}

	onload(): void {
		this.registerEvent(this.plugin.index.on('changed', () => this.rerender()));
		// Wait a frame so the block has its width.
		window.requestAnimationFrame(() => this.render());
	}

	render(): void {
		const el = this.containerEl;
		el.empty();
		el.addClass('pg-block');
		const settings = this.plugin.settings;
		const o = parseBlock(this.source, settings.statuses);
		const filter: GardenFilter = { ...EMPTY_FILTER, statuses: o.statuses, folders: o.folder ? [o.folder] : [], tags: o.tag ? [o.tag] : [] };
		const shown = new Set(o.statuses.length ? o.statuses : settings.statuses.filter((s) => s.showInGarden).map((s) => s.id));
		const notes = this.plugin.index.notes().filter((n) => shown.has(n.status) && matchesFilter(n, filter));
		const box = el.createDiv({ cls: 'pg-garden' });
		if (!notes.length) {
			box.createDiv({ cls: 'pg-empty', text: 'No notes here yet.' });
		} else {
			const width = el.clientWidth || 600;
			drawGarden(this.plugin, box, {
				notes,
				highlight: null,
				arrangement: o.arrange ?? settings.arrangement,
				tilt: settings.tilt,
				ground: settings.showGround,
				seed: this.seed,
				iconSize: o.size || fitIconSize(notes.length, width, 1e6, settings.tilt, settings.spacing, 36, 8),
				spacing: settings.spacing,
				hoverSource: 'preview',
				hoverParent: this,
			});
		}
		if (o.legend) {
			const legend = el.createDiv({ cls: 'pg-legend pg-block-legend' });
			const counts = countByStatus(notes);
			for (const s of settings.statuses) {
				const c = counts.get(s.id);
				if (!c) continue;
				const chip = legend.createSpan({ cls: 'pg-chip is-static' });
				statusIcon(this.plugin.app, chip, s, 16);
				chip.createSpan({ cls: 'pg-chip-count', text: String(c) });
				chip.createSpan({ cls: 'pg-chip-name', text: s.name });
			}
		}
	}
}
