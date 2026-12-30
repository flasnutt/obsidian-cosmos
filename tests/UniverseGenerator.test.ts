import { describe, expect, it } from 'vitest';
import { ObjectRegistry } from '../src/core/ObjectRegistry';
import { STAGES, type CosmosModel, type CosmosNode, type GalaxyNode, type PlanetNode, type SystemNode } from '../src/types';
import { file, folder, generate, indexOf, inventVault } from './helpers';

const nodes = (model: CosmosModel): CosmosNode[] => {
	const walk = (node: CosmosNode): CosmosNode[] => [node, ...node.children.flatMap(walk)];
	return walk(model.root);
};
const ofKind = <K extends CosmosNode['kind']>(model: CosmosModel, kind: K) =>
	nodes(model).filter((node): node is Extract<CosmosNode, { kind: K }> => node.kind === kind);

describe('solar system', () => {
	const model = generate(indexOf([...inventVault(4, 1, 3), folder('Empty'), file('loose.md')]));

	it('makes one planet per folder and one moon per note', () => {
		expect(model.stage).toBe('solar');
		expect(model.counts).toMatchObject({ system: 1, planet: 9, moon: 25 });
		expect(model.byPath.has('Empty')).toBe(true);
	});

	it('gives the first ten folders ten different kinds of planet', () => {
		const kinds = ofKind(generate(indexOf(inventVault(10, 0, 1))), 'planet').map((p) => p.traits.archetype);
		expect(new Set(kinds).size).toBe(10);
	});

	it('works for an empty vault', () => {
		expect(generate(indexOf([])).counts).toMatchObject({ system: 1, planet: 0, moon: 0 });
	});
});

describe('every stage', () => {
	const index = indexOf([...inventVault(9, 16, 3), file('loose.md'), folder('Empty')]);

	it.each(STAGES)('%s represents every file and folder exactly once', (stage) => {
		const model = generate(index, { autoProgression: false, manualStage: stage });
		const sources = nodes(model).filter((node) => node.source.type !== 'collection').map((node) => node.source.path);
		expect(new Set(sources).size).toBe(sources.length);
		const all = [...index.files.keys(), ...index.folders.keys()];
		expect(all.filter((path) => path !== '/' && !sources.includes(path))).toEqual([]);
		expect(new Set(nodes(model).map((node) => node.id)).size).toBe(nodes(model).length);
		expect(model.root.noteCount).toBe(index.files.size);
	});

	it.each(STAGES)('%s gives finite positions and orbits that never touch', (stage) => {
		const model = generate(index, { autoProgression: false, manualStage: stage });
		for (const system of ofKind(model, 'system')) {
			expect(system.traits.position.every(Number.isFinite)).toBe(true);
			const planets = system.children.filter((c): c is PlanetNode => c.kind === 'planet').sort((a, b) => a.traits.orbit.radius - b.traits.orbit.radius);
			let edge = system.traits.radius;
			for (const { traits } of planets) {
				const { radius, eccentricity } = traits.orbit;
				expect(radius * (1 - eccentricity) - traits.extent).toBeGreaterThan(edge);
				edge = radius * (1 + eccentricity) + traits.extent;
			}
		}
	});
});

describe('growth', () => {
	it('reaches larger stages with real structure', () => {
		expect(generate(indexOf(inventVault(4, 6, 2))).stage).toBe('galaxy');
		const galaxies = generate(indexOf(inventVault(8, 12, 2)));
		expect(galaxies.stage).toBe('galaxies');
		expect(galaxies.counts.galaxy).toBeGreaterThanOrEqual(4);
		const universe = generate(indexOf(inventVault(25, 20, 1)));
		expect(universe.stage).toBe('universe');
		expect(universe.counts.cluster).toBeGreaterThanOrEqual(2);
	});

	it('reaches a multiverse with several universes', () => {
		const entries = ['Work', 'Study', 'Life'].flatMap((name) => [
			folder(name),
			...inventVault(20, 24, 0).map((entry) => ({ ...entry, path: `${name}/${entry.path}` })),
		]);
		const model = generate(indexOf(entries));
		expect(model.stage).toBe('multiverse');
		expect(model.counts.universe).toBeGreaterThanOrEqual(3);
	});
});

describe('stability', () => {
	const systems = (model: CosmosModel) => new Map(ofKind(model, 'system').map((s: SystemNode) => [s.id, s.traits.position]));

	it('gives the same result for the same vault', () => {
		const make = () => generate(indexOf(inventVault(5, 5, 4)));
		expect(systems(make())).toEqual(systems(make()));
	});

	it('does not move existing systems when a folder is added', () => {
		const index = indexOf(inventVault(4, 8, 2));
		const registry = new ObjectRegistry();
		const before = systems(generate(index, {}, registry));
		index.add(folder('AAA first in the alphabet'));
		const after = systems(generate(index, {}, registry));
		expect(after.size).toBe(before.size + 1);
		for (const [id, position] of before) expect(after.get(id)).toEqual(position);
	});

	it('keeps the identity and look of a renamed folder', () => {
		const index = indexOf(inventVault(5, 0, 2));
		const registry = new ObjectRegistry();
		const before = generate(index, {}, registry);
		const id = before.byPath.get('Area 2') as string;
		registry.rename('Area 2', 'Renamed');
		index.rename('Area 2', 'Renamed');
		const after = generate(index, {}, registry);
		expect(after.byPath.get('Renamed')).toBe(id);
		expect((after.byId.get(id) as PlanetNode).traits).toEqual((before.byId.get(id) as PlanetNode).traits);
	});

	it('changes the look only for random generation', () => {
		const index = indexOf(inventVault(4, 6, 1));
		const at = (generation: 'random' | 'deterministic', randomSeed: number) => systems(generate(index, { generation, randomSeed }));
		expect(at('deterministic', 1)).toEqual(at('deterministic', 2));
		expect(at('random', 1)).not.toEqual(at('random', 2));
	});
});

describe('limits and styles', () => {
	it('leaves out the least recently edited notes first', () => {
		const entries = [folder('A'), ...Array.from({ length: 300 }, (_, i) => file(`A/${i}.md`, 10, i, i))];
		const model = generate(indexOf(entries), { maxObjects: 102 });
		expect(model.omitted).toBe(200);
		expect(model.byPath.has('A/299.md')).toBe(true);
		expect(model.byPath.has('A/0.md')).toBe(false);
	});

	it('gives every folder its own star when asked to', () => {
		const model = generate(indexOf(inventVault(4, 5, 0)), { planetsPerSystem: 0 });
		expect(model.counts.system).toBe(24);
	});

	it('uses the chosen style for all galaxies but the chosen home', () => {
		const model = generate(indexOf(inventVault(8, 12, 1)), { galaxyStyle: 'elliptical', homeGalaxy: 'natural' });
		expect(ofKind(model, 'galaxy').every((g: GalaxyNode) => g.traits.type === 'elliptical')).toBe(true);
	});

	it('handles ten thousand notes quickly', () => {
		const index = indexOf(inventVault(20, 24, 20));
		const start = performance.now();
		generate(index);
		expect(performance.now() - start).toBeLessThan(1500);
	});
});
