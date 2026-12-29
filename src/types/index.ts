/** Shared data types. Nothing here depends on Obsidian or Three.js. */

export const STAGES = ['solar', 'galaxy', 'galaxies', 'universe', 'multiverse'] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_NAMES: Record<Stage, string> = {
	solar: 'Solar system',
	galaxy: 'Galaxy',
	galaxies: 'Multiple galaxies',
	universe: 'Universe',
	multiverse: 'Multiverse',
};

export type FileKind = 'note' | 'document' | 'attachment';

export interface FileEntry {
	path: string;
	name: string;
	parent: string;
	kind: FileKind;
	size: number;
	ctime: number;
	mtime: number;
	hidden: boolean;
}

export interface FolderEntry {
	path: string;
	name: string;
	/** `null` only for the vault root. */
	parent: string | null;
	hidden: boolean;
}

export type Vec3 = [number, number, number];

export type BodyKind = 'multiverse' | 'universe' | 'cluster' | 'galaxy' | 'system' | 'planet' | 'moon';

/** What a celestial body stands for. Every folder and file has at most one body. */
export type Source =
	| { type: 'file'; path: string }
	| { type: 'folder'; path: string }
	/** A container without a folder of its own, such as the multiverse around all universes. */
	| { type: 'collection'; path: string };

export interface Orbit {
	/** Semi-major axis, in units of the scene. */
	radius: number;
	eccentricity: number;
	inclination: number;
	ascendingNode: number;
	phase: number;
	/** Radians per second at normal speed. */
	speed: number;
}

export const ARCHETYPES = [
	'terran',
	'jovian',
	'desert',
	'ringed',
	'cratered',
	'iceGiant',
	'venusian',
	'frozen',
	'volcanic',
	'oceanic',
] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export interface PlanetTraits {
	archetype: Archetype;
	radius: number;
	/** Radius of the sphere that contains the planet, its rings and all of its moons. */
	extent: number;
	orbit: Orbit;
	tilt: number;
	spin: number;
	rings: boolean;
}

export interface MoonTraits {
	radius: number;
	orbit: Orbit;
	spin: number;
	variant: number;
}

export type ActivityProfile = 'quiet' | 'active' | 'highly active';

export interface StarTraits {
	temperature: number;
	spectralClass: string;
	radius: number;
	activity: ActivityProfile;
	/** Position inside the galaxy; the disc has radius 1. */
	position: Vec3;
	/** Radius of the outermost orbit. */
	extent: number;
}

export type GalaxyType = 'spiral' | 'barred' | 'elliptical' | 'lenticular' | 'irregular';

export interface GalaxyTraits {
	type: GalaxyType;
	arms: number;
	/** Pitch of the arms in radians; larger is more open. */
	pitch: number;
	bulge: number;
	dust: number;
	warmth: number;
	radius: number;
	position: Vec3;
	/** Unit vector along the axis of rotation. */
	axis: Vec3;
}

export interface UniverseTraits {
	radius: number;
	position: Vec3;
	hue: number;
	density: number;
}

export interface ClusterTraits {
	position: Vec3;
	radius: number;
}

interface NodeBase {
	id: string;
	name: string;
	source: Source;
	seed: number;
	parent: CosmosNode | null;
	children: CosmosNode[];
	noteCount: number;
	folderCount: number;
	mtime: number;
}

export type MultiverseNode = NodeBase & { kind: 'multiverse' };
export type UniverseNode = NodeBase & { kind: 'universe'; traits: UniverseTraits };
export type ClusterNode = NodeBase & { kind: 'cluster'; traits: ClusterTraits };
export type GalaxyNode = NodeBase & { kind: 'galaxy'; traits: GalaxyTraits };
export type SystemNode = NodeBase & { kind: 'system'; traits: StarTraits };
export type PlanetNode = NodeBase & { kind: 'planet'; traits: PlanetTraits };
export type MoonNode = NodeBase & { kind: 'moon'; traits: MoonTraits };

export type CosmosNode =
	| MultiverseNode
	| UniverseNode
	| ClusterNode
	| GalaxyNode
	| SystemNode
	| PlanetNode
	| MoonNode;

/** Nodes that own a scene the camera can be inside of. */
export type SceneNode = MultiverseNode | UniverseNode | GalaxyNode | SystemNode;

export const isSceneNode = (node: CosmosNode): node is SceneNode =>
	node.kind === 'multiverse' || node.kind === 'universe' || node.kind === 'galaxy' || node.kind === 'system';

export interface CosmosModel {
	stage: Stage;
	reason: string;
	root: SceneNode;
	byId: Map<string, CosmosNode>;
	/** Path of a file or folder to the id of its body. */
	byPath: Map<string, string>;
	counts: Record<BodyKind, number>;
	/** Files left out because of the configured maximum. */
	omitted: number;
}
