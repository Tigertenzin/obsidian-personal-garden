// Options of the ```garden``` code block (pure, so it can be tested).
import type { Arrangement } from './settings';
import { UNPLANTED } from './model';

export interface BlockOptions {
	statuses: string[];
	folder: string;
	tag: string;
	arrange: Arrangement | null;
	size: number;
	legend: boolean;
}

export function parseBlock(source: string, statusIds: { id: string; name: string }[]): BlockOptions {
	const o: BlockOptions = { statuses: [], folder: '', tag: '', arrange: null, size: 0, legend: true };
	for (const line of source.split('\n')) {
		const m = line.match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/);
		if (!m) continue;
		const key = m[1].toLowerCase();
		const val = m[2];
		if (key === 'status' || key === 'statuses') {
			o.statuses = val.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).map((x) => {
				if (x === 'unplanted') return UNPLANTED;
				const s = statusIds.find((st) => st.id.toLowerCase() === x || st.name.toLowerCase() === x);
				return s ? s.id : x;
			});
		} else if (key === 'folder') o.folder = val.replace(/^\/+|\/+$/g, '');
		else if (key === 'tag') o.tag = val.replace(/^#/, '');
		else if (key === 'arrange' || key === 'arrangement') {
			if (['random', 'status', 'folder', 'modified', 'created'].includes(val)) o.arrange = val as Arrangement;
		} else if (key === 'size') o.size = Math.max(6, Math.min(96, parseInt(val, 10) || 0));
		else if (key === 'legend') o.legend = !/^(false|no|off|0)$/i.test(val);
	}
	return o;
}
