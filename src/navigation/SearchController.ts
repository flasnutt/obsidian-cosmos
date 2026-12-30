import { placeNodes } from '../core/Places';
import type { BodyKind, CosmosModel, CosmosNode } from '../types';

export interface SearchResult {
	node: CosmosNode;
	title: string;
	detail: string;
}

interface Entry {
	node: CosmosNode;
	name: string;
	path: string;
	kind: string;
}

/** What each kind of object is called in the interface. */
export const KIND_NAMES: Record<BodyKind, string> = {
	blackhole: 'Black hole',
	multiverse: 'Multiverse',
	universe: 'Universe',
	cluster: 'Galaxy cluster',
	galaxy: 'Galaxy',
	system: 'Star',
	planet: 'Planet',
	moon: 'Moon',
};

export const displayName = (node: CosmosNode): string => (node.source.type === 'file' ? node.name.replace(/\.md$/i, '') : node.name);

const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Finds notes, folders and the objects that stand for them. */
export class SearchController {
	private entries: Entry[] = [];

	setModel(model: CosmosModel): void {
		this.entries = [...model.byId.values(), ...placeNodes()].map((node) => ({
			node,
			name: fold(displayName(node)),
			path: fold(node.source.path),
			kind: fold(`${KIND_NAMES[node.kind]} ${node.source.type === 'file' ? 'note' : node.source.type}`),
		}));
	}

	/** Every word has to appear in the name, the path or the kind, as in "planet work". */
	search(query: string, limit = 40): SearchResult[] {
		const words = fold(query).split(/\s+/).filter(Boolean);
		if (words.length === 0) return [];
		const found: { entry: Entry; score: number }[] = [];
		for (const entry of this.entries) {
			let score = 0;
			for (const word of words) {
				const at = entry.name.indexOf(word);
				if (entry.name === word) score += 100;
				else if (at === 0) score += 60;
				else if (at > 0) score += /[\s\-_.(]/.test(entry.name[at - 1] ?? '') ? 45 : 30;
				else if (entry.kind.includes(word)) score += 14;
				else if (entry.path.includes(word)) score += 10;
				else {
					score = -1;
					break;
				}
			}
			if (score > 0) found.push({ entry, score: score - entry.name.length * 0.05 + (entry.node.source.type === 'folder' ? 3 : 0) });
		}
		found.sort((a, b) => b.score - a.score || (a.entry.name < b.entry.name ? -1 : 1));
		return found.slice(0, limit).map(({ entry: { node } }) => ({
			node,
			title: displayName(node),
			detail: node.source.type === 'real' ? 'Real Solar System' : [KIND_NAMES[node.kind], node.source.path === '/' ? '' : node.source.path].filter(Boolean).join(' · '),
		}));
	}
}
