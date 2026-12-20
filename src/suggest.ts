// Folder and tag suggestions as you type, and chip lists edited with them (settings and the garden panel).
import { AbstractInputSuggest, App, getAllTags, setIcon, TFolder } from 'obsidian';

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

/** Every folder in the vault (no counts). */
export function vaultFolders(app: App): [string, number?][] {
	return app.vault.getAllLoadedFiles()
		.filter((f): f is TFolder => f instanceof TFolder && f.path !== '/')
		.map((f) => [f.path]);
}

/** Every tag in the vault (without "#") with how many notes use it, most used first. */
export function vaultTags(app: App): [string, number][] {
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

/** Suggests folders (best name matches first). `source` defaults to every folder in the vault. */
export class FolderSuggest extends AbstractInputSuggest<[string, number?]> {
	constructor(
		app: App,
		private input: HTMLInputElement,
		private onPick: (v: string) => void,
		private skip: (v: string) => boolean = () => false,
		private source: () => [string, number?][] = () => vaultFolders(app),
		/** Clear the box after picking (chip lists) instead of leaving the folder in it. */
		private clearOnPick = false,
	) {
		super(app, input);
	}
	getSuggestions(q: string): [string, number?][] {
		const lq = q.toLowerCase();
		return this.source()
			.filter(([p]) => p.toLowerCase().includes(lq) && !this.skip(p))
			.sort((a, b) => matchRank(a[0], lq) - matchRank(b[0], lq) || a[0].localeCompare(b[0]))
			.slice(0, 50);
	}
	renderSuggestion([p, n]: [string, number?], el: HTMLElement): void {
		el.addClass('pg-count-suggestion');
		el.createSpan({ text: p });
		if (n !== undefined) el.createSpan({ cls: 'pg-muted', text: String(n) });
	}
	selectSuggestion([p]: [string, number?]): void {
		this.input.value = this.clearOnPick ? '' : p;
		this.onPick(p);
		this.close();
	}
}

/** Suggests tags (ones starting with what was typed first, then by use). `source` defaults to the vault's tags. */
export class TagSuggest extends AbstractInputSuggest<[string, number]> {
	private tags: [string, number][] | null = null;
	constructor(
		app: App,
		private input: HTMLInputElement,
		private onPick: (v: string) => void,
		private skip: (v: string) => boolean = () => false,
		private source: (() => [string, number][]) | null = null,
	) {
		super(app, input);
	}
	getSuggestions(q: string): [string, number][] {
		const tags = this.source ? this.source() : (this.tags ??= vaultTags(this.app));
		const lq = q.toLowerCase().replace(/^#/, '');
		const start = (t: string) => (t.toLowerCase().split('/').some((part) => part.startsWith(lq)) ? 0 : 1);
		return tags.filter(([t]) => t.toLowerCase().includes(lq) && !this.skip(t))
			.sort((a, b) => start(a[0]) - start(b[0]) || b[1] - a[1])
			.slice(0, 50);
	}
	renderSuggestion([t, n]: [string, number], el: HTMLElement): void {
		el.addClass('pg-count-suggestion');
		el.createSpan({ text: '#' + t });
		el.createSpan({ cls: 'pg-muted', text: String(n) });
	}
	selectSuggestion([t]: [string, number]): void {
		this.input.value = '';
		this.onPick(t);
		this.close();
	}
}

export interface ChipListOptions {
	input: HTMLInputElement;
	chips: HTMLElement;
	values: () => string[];
	set: (v: string[]) => void | Promise<void>;
	normalize: (v: string) => string;
	label: (v: string) => string;
	/** Attaches the suggestions to the input; `pick` adds a value, `skip` hides ones already in the list. */
	suggest: (input: HTMLInputElement, pick: (v: string) => void, skip: (v: string) => boolean) => unknown;
	exists?: (v: string) => boolean;
	missing?: string;
	empty?: string;
}

/**
 * A list edited with a search box: suggestions as you type, Enter adds what was typed, and each
 * entry shows as a removable chip (dashed with a "?" when `exists` says it isn't in the vault).
 * Returns a function that redraws the chips.
 */
export function chipList(o: ChipListOptions): () => void {
	const has = (v: string) => o.values().some((x) => x.toLowerCase() === v.toLowerCase());
	const render = () => {
		o.chips.empty();
		if (!o.values().length && o.empty) o.chips.createSpan({ cls: 'pg-muted pg-small', text: o.empty });
		for (const v of o.values()) {
			const chip = o.chips.createSpan({ cls: 'pg-chip-item' });
			chip.createSpan({ text: o.label(v) });
			if (o.exists && !o.exists(v)) {
				chip.addClass('is-missing');
				if (o.missing) chip.setAttribute('aria-label', o.missing);
			}
			const x = chip.createSpan({ cls: 'pg-chip-remove', attr: { 'aria-label': 'Remove' } });
			setIcon(x, 'x');
			x.addEventListener('click', async () => {
				await o.set(o.values().filter((y) => y !== v));
				render();
			});
		}
	};
	const add = async (raw: string) => {
		const v = o.normalize(raw);
		o.input.value = '';
		if (!v || has(v)) return;
		await o.set([...o.values(), v]);
		render();
	};
	o.suggest(o.input, (v) => void add(v), has);
	o.input.addEventListener('keydown', (evt) => {
		// Enter adds what was typed, unless a suggestion is highlighted (picking it adds that instead).
		if (evt.key === 'Enter' && o.input.value.trim() && !document.querySelector('.suggestion-container .suggestion-item.is-selected')) {
			evt.preventDefault();
			void add(o.input.value);
		}
	});
	render();
	return render;
}
