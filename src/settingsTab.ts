import { AbstractInputSuggest, App, getAllTags, PluginSettingTab, setIcon, Setting, TFile, TFolder } from 'obsidian';
import type PersonalGardenPlugin from './main';
import { Arrangement, blankStatus, DEFAULT_SETTINGS, IconStyle, Tilt } from './settings';
import { statusIcon } from './ui';

class FolderSuggest extends AbstractInputSuggest<string> {
	/** `skip`: folders not to suggest (e.g. ones already in the list). */
	constructor(app: App, private input: HTMLInputElement, private onPick: (v: string) => void, private skip: (v: string) => boolean = () => false) {
		super(app, input);
	}
	getSuggestions(q: string): string[] {
		const lq = q.toLowerCase();
		return this.app.vault.getAllLoadedFiles()
			.filter((f): f is TFolder => f instanceof TFolder && f.path !== '/')
			.map((f) => f.path)
			.filter((p) => p.toLowerCase().includes(lq) && !this.skip(p))
			.sort((a, b) => matchRank(a, lq) - matchRank(b, lq) || a.localeCompare(b))
			.slice(0, 50);
	}
	renderSuggestion(v: string, el: HTMLElement): void { el.setText(v); }
	selectSuggestion(v: string): void {
		this.input.value = v;
		this.onPick(v);
		this.close();
	}
}

/**
 * How well a folder path matches a query (lower is better): a folder name starting with the
 * query beats one containing it, and shallower folders come first.
 */
export function matchRank(path: string, lq: string): number {
	const parts = path.toLowerCase().split('/');
	const at = parts.findIndex((part) => part.includes(lq));
	const startsWord = at >= 0 && parts.slice(at).some((part) => part.startsWith(lq) || part.includes(' ' + lq) || part.includes('-' + lq));
	return (startsWord ? 0 : 100) + (at >= 0 ? at * 10 : 50) + parts.length;
}

/** Every tag in the vault (without "#") with how many notes use it, most used first. */
function vaultTags(app: App): [string, number][] {
	const counts = new Map<string, number>();
	for (const f of app.vault.getMarkdownFiles()) {
		const cache = app.metadataCache.getFileCache(f);
		if (!cache) continue;
		for (const t of new Set((getAllTags(cache) ?? []).map((x) => x.replace(/^#/, '')))) {
			counts.set(t, (counts.get(t) ?? 0) + 1);
		}
	}
	return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

class TagSuggest extends AbstractInputSuggest<[string, number]> {
	private tags: [string, number][] | null = null;
	constructor(app: App, private input: HTMLInputElement, private onPick: (v: string) => void, private skip: (v: string) => boolean = () => false) {
		super(app, input);
	}
	getSuggestions(q: string): [string, number][] {
		this.tags ??= vaultTags(this.app);
		const lq = q.toLowerCase().replace(/^#/, '');
		// Tags that start with what was typed (or have a part that does) first, then by use.
		const start = (t: string) => (t.toLowerCase().split('/').some((part) => part.startsWith(lq)) ? 0 : 1);
		return this.tags.filter(([t]) => t.toLowerCase().includes(lq) && !this.skip(t))
			.sort((a, b) => start(a[0]) - start(b[0]) || b[1] - a[1])
			.slice(0, 50);
	}
	renderSuggestion([t, n]: [string, number], el: HTMLElement): void {
		el.addClass('pg-tag-suggestion');
		el.createSpan({ text: '#' + t });
		el.createSpan({ cls: 'pg-muted', text: String(n) });
	}
	selectSuggestion([t]: [string, number]): void {
		this.input.value = t;
		this.onPick(t);
		this.close();
	}
}

class ImageSuggest extends AbstractInputSuggest<string> {
	constructor(app: App, private input: HTMLInputElement, private onPick: (v: string) => void) {
		super(app, input);
	}
	getSuggestions(q: string): string[] {
		const lq = q.toLowerCase();
		return this.app.vault.getFiles()
			.filter((f: TFile) => /^(png|gif|svg|webp|jpe?g|avif|bmp)$/i.test(f.extension))
			.map((f) => f.path)
			.filter((p) => p.toLowerCase().includes(lq))
			.slice(0, 50);
	}
	renderSuggestion(v: string, el: HTMLElement): void { el.setText(v); }
	selectSuggestion(v: string): void {
		this.input.value = v;
		this.onPick(v);
		this.close();
	}
}

export class GardenSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: PersonalGardenPlugin) {
		super(app, plugin);
	}

	private async save(redraw = false): Promise<void> {
		await this.plugin.saveSettings();
		if (redraw) this.display();
	}

	/**
	 * A list setting edited with a search box: suggestions from the vault, Enter adds what was
	 * typed, and each entry shows as a removable chip (flagged when it doesn't exist in the vault).
	 */
	private listPicker(el: HTMLElement, o: {
		name: string;
		desc: string;
		placeholder: string;
		values: () => string[];
		set: (v: string[]) => void;
		normalize: (v: string) => string;
		exists: (v: string) => boolean;
		missing: string;
		label: (v: string) => string;
		suggest: (input: HTMLInputElement, pick: (v: string) => void, skip: (v: string) => boolean) => unknown;
	}): void {
		const setting = new Setting(el).setName(o.name).setDesc(o.desc).setClass('pg-list-picker');
		const chips = el.createDiv({ cls: 'pg-chips' });
		const has = (v: string) => o.values().some((x) => x.toLowerCase() === v.toLowerCase());
		const render = () => {
			chips.empty();
			if (!o.values().length) chips.createSpan({ cls: 'pg-muted pg-small', text: 'None yet.' });
			for (const v of o.values()) {
				const chip = chips.createSpan({ cls: 'pg-chip-item' });
				chip.createSpan({ text: o.label(v) });
				if (!o.exists(v)) {
					chip.addClass('is-missing');
					chip.setAttribute('aria-label', o.missing);
				}
				const x = chip.createSpan({ cls: 'pg-chip-remove', attr: { 'aria-label': 'Remove' } });
				setIcon(x, 'x');
				x.addEventListener('click', async () => {
					o.set(o.values().filter((y) => y !== v));
					await this.save();
					render();
				});
			}
		};
		const add = async (raw: string, input: HTMLInputElement) => {
			const v = o.normalize(raw);
			input.value = '';
			if (!v || has(v)) return;
			o.set([...o.values(), v]);
			await this.save();
			render();
		};
		setting.addSearch((search) => {
			search.setPlaceholder(o.placeholder);
			const input = search.inputEl;
			o.suggest(input, (v) => void add(v, input), has);
			input.addEventListener('keydown', (evt) => {
				// Enter adds what was typed (when no suggestion is highlighted; picking one adds it too).
				if (evt.key === 'Enter' && input.value.trim() && !document.querySelector('.suggestion-container .suggestion-item.is-selected')) {
					evt.preventDefault();
					void add(input.value, input);
				}
			});
		});
		render();
	}

	display(): void {
		const el = this.containerEl;
		el.empty();
		const s = this.plugin.settings;

		new Setting(el).setName('Watched folders').setHeading()
			.setDesc('Notes in these folders (and their subfolders) should always have a status. New notes get the folder’s status automatically, and “Find notes missing a garden status” lists the ones that don’t.');

		new Setting(el)
			.setName('Plant new notes automatically')
			.setDesc('When a note is created in (or moved into) a watched folder and still has no status once it has been left alone for a moment, add the folder’s status to its frontmatter. Notes created while Obsidian was closed are caught up when it starts.')
			.addToggle((t) => t.setValue(s.autoPlant).onChange(async (v) => { s.autoPlant = v; await this.save(); }));
		new Setting(el)
			.setName('Wait before planting')
			.setDesc('Seconds a new note must go unchanged before its status is added. Every edit restarts the wait, so a slow template just delays it.')
			.addSlider((sl) => sl.setLimits(1, 15, 0.5).setValue(s.autoPlantDelayMs / 1000).setDynamicTooltip()
				.onChange(async (v) => { s.autoPlantDelayMs = v * 1000; await this.save(); }));

		s.watchedFolders.forEach((w, i) => {
			const row = new Setting(el).setClass('pg-setting-folder');
			row.addSearch((search) => {
				search.setPlaceholder('Folder').setValue(w.folder);
				new FolderSuggest(this.app, search.inputEl, async (v) => { w.folder = v; await this.save(); });
				search.onChange(async (v) => { w.folder = v.trim(); await this.save(); });
			});
			row.addDropdown((d) => {
				for (const st of s.statuses) d.addOption(st.id, `${st.emoji} ${st.name}`);
				d.setValue(w.status).onChange(async (v) => { w.status = v; await this.save(); });
			});
			row.addExtraButton((b) => b.setIcon('trash').setTooltip('Remove').onClick(async () => {
				s.watchedFolders.splice(i, 1);
				await this.save(true);
			}));
		});
		new Setting(el).addButton((b) => b.setButtonText('Add watched folder').onClick(async () => {
			s.watchedFolders.push({ folder: '', status: s.statuses[0]?.id ?? 'sapling' });
			await this.save(true);
		}));

		new Setting(el).setName('Left out').setHeading();
		this.listPicker(el, {
			name: 'Excluded folders',
			desc: 'Notes in these folders (and their subfolders) never appear in the garden, lists or checks (template folders, for example). Type to pick a folder from your vault.',
			placeholder: 'Add a folder…',
			values: () => s.excludedFolders,
			set: (v) => { s.excludedFolders = v; },
			normalize: (v) => v.trim().replace(/^\/+|\/+$/g, ''),
			exists: (v) => this.app.vault.getAbstractFileByPath(v) instanceof TFolder,
			missing: 'No folder with this name in the vault',
			label: (v) => v,
			suggest: (input, pick, skip) => new FolderSuggest(this.app, input, pick, skip),
		});
		const known = new Set(vaultTags(this.app).map(([t]) => t.toLowerCase()));
		this.listPicker(el, {
			name: 'Excluded tags',
			desc: 'Notes with these tags (or tags nested under them, e.g. #dashboard/home) are left out. Type to pick a tag from your vault.',
			placeholder: 'Add a tag…',
			values: () => s.excludedTags,
			set: (v) => { s.excludedTags = v; },
			normalize: (v) => v.trim().replace(/^#/, ''),
			exists: (v) => known.has(v.toLowerCase()) || [...known].some((k) => k.startsWith(v.toLowerCase() + '/')),
			missing: 'No note uses this tag right now',
			label: (v) => '#' + v,
			suggest: (input, pick, skip) => new TagSuggest(this.app, input, pick, skip),
		});

		new Setting(el).setName('Garden').setHeading();
		new Setting(el)
			.setName('Shape')
			.setDesc('Isometric (a wide, low diamond), or a flat diamond (a square grid turned 45°).')
			.addDropdown((d) => d.addOptions({ isometric: 'Isometric', flat: 'Flat diamond' }).setValue(s.tilt)
				.onChange(async (v) => { s.tilt = v as Tilt; await this.save(); }));
		new Setting(el)
			.setName('Icons')
			.setDesc('Each status’s own image (set below; its emoji when there’s none), the built-in line drawings, or each status’s emoji.')
			.addDropdown((d) => d.addOptions({ images: 'My images', lineArt: 'Line art', emoji: 'Emoji' }).setValue(s.iconStyle)
				.onChange(async (v) => { s.iconStyle = v as IconStyle; await this.save(true); }));
		if (s.iconStyle === 'emoji') {
			new Setting(el)
				.setName('Unplanted emoji')
				.setDesc('Shown for notes in watched folders that have no status yet.')
				.addText((t) => { t.inputEl.addClass('pg-emoji-input'); t.setValue(s.unplantedEmoji).onChange(async (v) => { s.unplantedEmoji = v.trim(); await this.save(); }); });
		}
		new Setting(el)
			.setName('Grass ground')
			.setDesc('Draw a checkered grass ground under the plants.')
			.addToggle((t) => t.setValue(s.showGround).onChange(async (v) => { s.showGround = v; await this.save(); }));
		new Setting(el)
			.setName('Default arrangement')
			.addDropdown((d) => d.addOptions({
				random: 'Scattered (random)', status: 'By status', folder: 'By folder', modified: 'By last modified', created: 'By created',
			}).setValue(s.arrangement).onChange(async (v) => { s.arrangement = v as Arrangement; await this.save(); }));
		new Setting(el)
			.setName('Show unplanted notes')
			.setDesc('Draw notes in watched folders that have no status as bare soil. (They always show when you filter for “Unplanted”.)')
			.addToggle((t) => t.setValue(s.showUnplanted).onChange(async (v) => { s.showUnplanted = v; await this.save(); }));
		new Setting(el)
			.setName('Notes in the sidebar’s “To tend” list')
			.addSlider((sl) => sl.setLimits(3, 30, 1).setValue(s.sidebarTendCount).setDynamicTooltip()
				.onChange(async (v) => { s.sidebarTendCount = v; await this.save(); }));
		new Setting(el)
			.setName('Status bar')
			.setDesc('Show the current note’s status in the status bar (click it to change the status).')
			.addToggle((t) => t.setValue(s.statusBar).onChange(async (v) => { s.statusBar = v; await this.save(); }));

		new Setting(el).setName('Statuses').setHeading()
			.setDesc('The growth stages, in order. “Moves on to” is where the Grow command can take a note. The tag is what gets written to frontmatter; matching ignores case and emoji, so “garden/sapling” also counts as a sapling.');
		s.statuses.forEach((st, i) => {
			const box = el.createDiv({ cls: 'pg-setting-status' });
			const head = new Setting(box).setName(`${st.emoji} ${st.name}`);
			statusIcon(this.app, head.nameEl, st, 20, 'pg-setting-icon');
			head.addExtraButton((b) => b.setIcon('arrow-up').setTooltip('Move up').setDisabled(i === 0).onClick(async () => {
				[s.statuses[i - 1], s.statuses[i]] = [s.statuses[i], s.statuses[i - 1]];
				await this.save(true);
			}));
			head.addExtraButton((b) => b.setIcon('trash').setTooltip('Delete this status').onClick(async () => {
				s.statuses.splice(i, 1);
				await this.save(true);
			}));
			new Setting(box).setName('Name and emoji')
				.addText((t) => t.setValue(st.name).onChange(async (v) => { st.name = v; await this.save(); }))
				.addText((t) => { t.inputEl.addClass('pg-emoji-input'); t.setValue(st.emoji).onChange(async (v) => { st.emoji = v; await this.save(); }); });
			new Setting(box).setName('Tag')
				.addText((t) => t.setValue(st.tag).onChange(async (v) => { st.tag = v.trim().replace(/^#/, ''); await this.save(); }));
			new Setting(box).setName('Image').setDesc('A vault image, used when Icons is “My images” (or for statuses without line art); the emoji is used when empty.')
				.addSearch((t) => {
					t.setValue(st.icon).setPlaceholder('path/to/icon.png');
					new ImageSuggest(this.app, t.inputEl, async (v) => { st.icon = v; await this.save(); });
					t.onChange(async (v) => { st.icon = v.trim(); await this.save(); });
				})
				.addSlider((sl) => sl.setLimits(0.4, 1.6, 0.1).setValue(st.scale).setDynamicTooltip()
					.onChange(async (v) => { st.scale = v; await this.save(); }));
			const grows = new Setting(box).setName('Moves on to')
				.setDesc('The stages Grow can take a note to, in order (the first is the usual next stage). None = it doesn’t grow.');
			const picks = grows.controlEl.createDiv({ cls: 'pg-grow-picks' });
			for (const o of s.statuses) {
				if (o.id === st.id) continue;
				const label = picks.createEl('label', { cls: 'pg-grow-pick' });
				const cb = label.createEl('input', { type: 'checkbox' });
				cb.checked = st.growsInto.includes(o.id);
				label.appendText(` ${o.emoji} ${o.name}`);
				cb.addEventListener('change', async () => {
					st.growsInto = cb.checked
						? s.statuses.map((x) => x.id).filter((id) => id === o.id || st.growsInto.includes(id))
						: st.growsInto.filter((id) => id !== o.id);
					await this.save();
				});
			}
			new Setting(box).setName('Moving on is called').setDesc('E.g. Grow, Revise, Revive: shown as “Revise → Sprout”.')
				.addText((t) => t.setValue(st.growLabel).onChange(async (v) => { st.growLabel = v.trim() || 'Grow'; await this.save(); }));
			new Setting(box).setName('Action label').setDesc('What the change-status menu calls setting this status.')
				.addText((t) => t.setValue(st.verb).onChange(async (v) => { st.verb = v; await this.save(); }));
			new Setting(box).setName('Description')
				.addText((t) => t.setValue(st.description).onChange(async (v) => { st.description = v; await this.save(); }));
			new Setting(box).setName('Draw in the garden').setDesc('Off: the notes still show in the list, just not in the picture.')
				.addToggle((t) => t.setValue(st.showInGarden).onChange(async (v) => { st.showInGarden = v; await this.save(); }));
		});
		new Setting(el)
			.addButton((b) => b.setButtonText('Add status').onClick(async () => {
				let id = 'status', n = 1;
				while (s.statuses.some((x) => x.id === id)) id = `status${++n}`;
				s.statuses.push(blankStatus(id));
				await this.save(true);
			}))
			.addButton((b) => b.setButtonText('Reset statuses to defaults').setWarning().onClick(async () => {
				s.statuses = structuredClone(DEFAULT_SETTINGS.statuses);
				await this.save(true);
			}));
	}
}
