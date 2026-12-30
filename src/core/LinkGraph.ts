import type { CosmosModel, CosmosNode, Vec3 } from '../types';
import { Random, hashString } from '../utils/MathUtils';

export interface Linked {
	path: string;
	/** Links in both directions together. */
	count: number;
}

/** Which notes link to which. Built from the link index Obsidian keeps, never from note contents. */
export class LinkGraph {
	private readonly neighbours = new Map<string, Map<string, number>>();
	/** Undirected pairs with the number of links between them. */
	readonly pairs: [string, string, number][] = [];

	constructor(links: Readonly<Record<string, Readonly<Record<string, number>>>>) {
		const add = (from: string, to: string, count: number): void => {
			const row = this.neighbours.get(from) ?? new Map<string, number>();
			row.set(to, (row.get(to) ?? 0) + count);
			this.neighbours.set(from, row);
		};
		for (const [from, targets] of Object.entries(links)) {
			for (const [to, count] of Object.entries(targets)) {
				if (from === to) continue;
				add(from, to, count);
				add(to, from, count);
			}
		}
		for (const [from, row] of this.neighbours) for (const [to, count] of row) if (from < to) this.pairs.push([from, to, count]);
	}

	/** Notes linked with a note, the closest first. */
	of(path: string): Linked[] {
		return [...(this.neighbours.get(path) ?? [])].map(([other, count]) => ({ path: other, count })).sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1));
	}
}

export interface Edge {
	/** Body in the scene. */
	a: string;
	/** The other body, or null if it lies outside the scene. */
	b: string | null;
	/** Direction to follow when the other end is outside. */
	towards: Vec3 | null;
	weight: number;
}

/**
 * Connections as they appear in one scene. Links between notes add up to links between the bodies
 * that contain them; links that leave the scene point towards where the other note is.
 */
export function sceneEdges(graph: LinkGraph, model: CosmosModel, scene: CosmosNode, present: (id: string) => boolean): Edge[] {
	const bodies = new Map<string, string | null>();
	const bodyFor = (path: string): string | null => {
		const known = bodies.get(path);
		if (known !== undefined) return known;
		let found: string | null = null;
		for (let at: CosmosNode | null = model.byId.get(model.byPath.get(path) ?? '') ?? null; at && at.id !== scene.id; at = at.parent) {
			// Clusters are regions, not objects a string could be tied to.
			if (at.kind !== 'cluster' && present(at.id)) {
				found = at.id;
				break;
			}
		}
		bodies.set(path, found);
		return found;
	};
	const edges = new Map<string, Edge>();
	const add = (key: string, edge: Omit<Edge, 'weight'>, weight: number): void => {
		const known = edges.get(key);
		if (known) known.weight += weight;
		else edges.set(key, { ...edge, weight });
	};
	for (const [from, to, count] of graph.pairs) {
		if (!model.byPath.has(from) || !model.byPath.has(to)) continue;
		const a = bodyFor(from);
		const b = bodyFor(to);
		if (a && b) {
			if (a !== b) add(a < b ? `${a}|${b}` : `${b}|${a}`, a < b ? { a, b, towards: null } : { a: b, b: a, towards: null }, count);
			continue;
		}
		const inside = a ?? b;
		if (!inside) continue;
		const outside = model.byId.get(model.byPath.get(a ? to : from) ?? '');
		const gate = outside && directionTo(scene, outside);
		if (gate) add(`${inside}>${gate.id}`, { a: inside, b: null, towards: gate.direction }, count);
	}
	return [...edges.values()].sort((x, y) => y.weight - x.weight);
}

/** Direction from a scene to something outside of it, taken from the smallest place that contains both. */
function directionTo(scene: CosmosNode, node: CosmosNode): { id: string; direction: Vec3 } | null {
	const above = new Map<CosmosNode, CosmosNode>();
	for (let at: CosmosNode = scene; at.parent; at = at.parent) above.set(at.parent, at);
	let last = node;
	for (let at = node.parent; at; at = at.parent) {
		const here = above.get(at);
		if (here) {
			const from = position(here);
			const to = position(last);
			const d: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
			const length = Math.hypot(...d);
			return { id: last.id, direction: length > 1e-6 ? [d[0] / length, d[1] / length, d[2] / length] : new Random(hashString(last.id)).direction() };
		}
		last = at;
	}
	return null;
}

const position = (node: CosmosNode): Vec3 =>
	node.kind === 'system' || node.kind === 'galaxy' || node.kind === 'cluster' || node.kind === 'universe' ? node.traits.position : [0, 0, 0];
