import { describe, expect, it } from 'vitest';
import { SOL, placeNode, placeNodes, realBody } from '../src/core/Places';
import { BRIGHT_STARS } from '../src/data/brightStars';
import { GALAXIES, GALAXY_IDS } from '../src/data/galaxies';
import { REPORTS } from '../src/data/reports';
import { BODY_IDS, bodyOf } from '../src/data/solarSystem';
import { SearchController } from '../src/navigation/SearchController';
import type { GalaxyNode } from '../src/types';
import { generate, indexOf, inventVault } from './helpers';

describe('reports', () => {
	it('covers every body completely', () => {
		for (const id of BODY_IDS) {
			const report = REPORTS[id];
			for (const text of [report.tagline, report.temperature, report.madeOf, report.surface, report.atmosphere, report.about]) expect(text.length, id).toBeGreaterThan(3);
			expect(report.discoveries.length, id).toBeGreaterThanOrEqual(2);
			expect(report.facts.length, id).toBeGreaterThanOrEqual(2);
		}
	});

	it('counts moons only for planets', () => {
		for (const id of BODY_IDS) expect(REPORTS[id].moons !== undefined, id).toBe(['planet', 'dwarf planet'].includes(bodyOf(id).class));
	});
});

describe('places', () => {
	it('has a node for every body and finds it by search', () => {
		const ids = [...placeNodes()].map(realBody).filter(Boolean);
		expect(new Set(ids)).toEqual(new Set(BODY_IDS));
		expect(placeNode(`${SOL}:europa`)?.parent?.id).toBe(`${SOL}:jupiter`);
		const search = new SearchController();
		search.setModel(generate(indexOf([])));
		expect(search.search('enceladus')[0]?.node.id).toBe(`${SOL}:enceladus`);
	});

	it('lists plausible stars', () => {
		for (const [ra, dec, magnitude] of BRIGHT_STARS) {
			expect(ra >= 0 && ra < 24 && Math.abs(dec) <= 90 && magnitude < 4).toBe(true);
		}
	});
});

describe('galaxies', () => {
	const index = indexOf(inventVault(4, 6, 1));
	it.each(GALAXY_IDS)('%s shapes the home galaxy and keeps systems inside it', (homeGalaxy) => {
		const root = generate(index, { homeGalaxy }).root as GalaxyNode;
		expect(root.traits).toMatchObject({ model: homeGalaxy, type: GALAXIES[homeGalaxy].form.type });
		for (const child of root.children) {
			if (child.kind !== 'system') continue;
			expect(Math.hypot(...child.traits.position)).toBeLessThan(1.25);
		}
	});

	it('gives other galaxies forms of their own', () => {
		const model = generate(indexOf(inventVault(12, 14, 1)));
		const galaxies = [...model.byId.values()].filter((node): node is GalaxyNode => node.kind === 'galaxy');
		expect(galaxies.filter(({ traits }) => traits.model).length).toBe(1);
		expect(new Set(galaxies.map(({ traits }) => traits.pitch)).size).toBeGreaterThan(galaxies.length / 2);
	});
});
