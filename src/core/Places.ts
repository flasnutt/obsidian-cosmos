import { BODY_IDS, bodyOf, moonsOf, sceneRadius, type BodyId, type RealBody } from '../data/solarSystem';
import type { BlackHoleNode, CosmosNode, PlanetNode, SystemNode } from '../types';

/**
 * Places that exist beside the vault's universe: the real Solar System and a black hole.
 * They use the same kind of nodes, so the camera, labels, search and history work there too.
 */
export const SOL = 'sol';
export const BLACK_HOLE = 'blackhole';
export type PlaceId = typeof SOL | typeof BLACK_HOLE;

const NO_ORBIT = { radius: 0, eccentricity: 0, inclination: 0, ascendingNode: 0, phase: 0, speed: 0 };

function bodyNode(body: RealBody, index: number, parent: CosmosNode): PlanetNode {
	const radius = sceneRadius(body, 'true');
	const node: PlanetNode = {
		id: `${SOL}:${body.id}`,
		name: body.name,
		source: { type: 'real', path: body.id },
		seed: 400 + index * 37,
		parent,
		children: [],
		noteCount: 0,
		folderCount: 0,
		mtime: 0,
		kind: 'planet',
		traits: { archetype: 'cratered', radius, extent: radius * (body.id === 'saturn' ? 2.3 : 1.3), orbit: { ...NO_ORBIT }, tilt: 0, spin: 0, rings: false },
	};
	node.children = moonsOf(body.id).map((moon) => bodyNode(moon, BODY_IDS.indexOf(moon.id), node));
	return node;
}

function solarSystem(): SystemNode {
	const sun = bodyOf('sun');
	const node: SystemNode = {
		id: SOL,
		name: 'Solar System',
		source: { type: 'real', path: 'sun' },
		seed: 5772,
		parent: null,
		children: [],
		noteCount: 0,
		folderCount: 0,
		mtime: 0,
		kind: 'system',
		traits: { temperature: 5772, spectralClass: 'G2V', radius: sceneRadius(sun, 'true'), activity: 'active', position: [0, 0, 0], extent: 6500 },
	};
	node.children = BODY_IDS.filter((id) => bodyOf(id).parent === 'sun').map((id) => bodyNode(bodyOf(id), BODY_IDS.indexOf(id), node));
	return node;
}

const blackHole: BlackHoleNode = {
	id: BLACK_HOLE,
	name: 'Black hole',
	source: { type: 'real', path: BLACK_HOLE },
	seed: 1915,
	parent: null,
	children: [],
	noteCount: 0,
	folderCount: 0,
	mtime: 0,
	kind: 'blackhole',
};

export const SOLAR_NODE = solarSystem();
const NODES = new Map<string, CosmosNode>();
const register = (node: CosmosNode): void => {
	NODES.set(node.id, node);
	node.children.forEach(register);
};
register(SOLAR_NODE);
register(blackHole);

export const placeNode = (id: string): CosmosNode | undefined => NODES.get(id);
export const placeNodes = (): Iterable<CosmosNode> => NODES.values();
export const isPlace = (node: CosmosNode): boolean => node.id === SOL || node.id === BLACK_HOLE;

/** The real body a node stands for. */
export function realBody(node: CosmosNode): BodyId | null {
	return node.source.type === 'real' && node.source.path !== BLACK_HOLE ? (node.source.path as BodyId) : null;
}
