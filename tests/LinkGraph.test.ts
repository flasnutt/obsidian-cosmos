import { describe, expect, it } from 'vitest';
import { LinkGraph, sceneEdges } from '../src/core/LinkGraph';
import type { CosmosNode } from '../src/types';
import { file, folder, generate, indexOf, inventVault } from './helpers';

describe('LinkGraph', () => {
	it('counts links in both directions together and ignores links to itself', () => {
		const graph = new LinkGraph({ 'a.md': { 'b.md': 2, 'a.md': 5 }, 'b.md': { 'a.md': 1, 'c.md': 1 } });
		expect(graph.of('a.md')).toEqual([{ path: 'b.md', count: 3 }]);
		expect(graph.of('b.md').map(({ path }) => path)).toEqual(['a.md', 'c.md']);
		expect(graph.pairs).toHaveLength(2);
		expect(graph.of('unknown.md')).toEqual([]);
	});
});

describe('sceneEdges', () => {
	const inside = (scene: CosmosNode) => {
		const ids = new Set<string>();
		const add = (node: CosmosNode): void => {
			ids.add(node.id);
			node.children.forEach(add);
		};
		scene.children.forEach(add);
		return (id: string): boolean => ids.has(id);
	};

	it('ties moons to each other in a solar system', () => {
		const model = generate(indexOf([folder('A'), folder('B'), file('A/1.md'), file('A/2.md'), file('B/3.md')]));
		const graph = new LinkGraph({ 'A/1.md': { 'A/2.md': 1, 'B/3.md': 4, 'gone.md': 1 } });
		const edges = sceneEdges(graph, model, model.root, inside(model.root));
		expect(edges.map(({ weight }) => weight)).toEqual([4, 1]);
		expect(edges.every(({ b }) => b !== null)).toBe(true);
	});

	it('adds links between notes up to links between stars, and points out of a system', () => {
		const model = generate(indexOf(inventVault(4, 6, 3)));
		expect(model.root.kind).toBe('galaxy');
		const graph = new LinkGraph({ 'Area 0/Note 0.md': { 'Area 1/Note 0.md': 1 }, 'Area 0/Note 1.md': { 'Area 1/Note 1.md': 2 } });
		const stars = new Set(model.root.children.map(({ id }) => id));
		const between = sceneEdges(graph, model, model.root, (id) => stars.has(id));
		expect(between).toHaveLength(1);
		expect(between[0]?.weight).toBe(3);

		const system = model.root.children.find((node) => node.source.path === 'Area 0') as CosmosNode;
		const leaving = sceneEdges(graph, model, system, inside(system));
		expect(leaving).toHaveLength(2);
		for (const edge of leaving) {
			expect(edge.b).toBeNull();
			expect(Math.hypot(...(edge.towards ?? [0, 0, 0]))).toBeCloseTo(1, 5);
		}
	});
});
