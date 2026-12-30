import {
	ARCHETYPES,
	type Archetype,
	type ActivityProfile,
	type BodyKind,
	type CosmosModel,
	type CosmosNode,
	type FileEntry,
	type GalaxyNode,
	type GalaxyForm,
	type MoonNode,
	type Orbit,
	type PlanetNode,
	type SceneNode,
	type Source,
	type SystemNode,
	type UniverseNode,
	type Vec3,
} from '../types';
import { GALAXIES, GALAXY_IDS, type GalaxyId } from '../data/galaxies';
import type { BodyId } from '../data/solarSystem';
import type { CosmosSettings } from '../settings/SettingsTypes';
import { ROOT } from '../utils/Helpers';
import { Random, TAU, armAngle, clamp, hashString } from '../utils/MathUtils';
import type { ObjectRegistry } from './ObjectRegistry';
import { decideStage, vaultSize, type VaultMetrics } from './ProgressionManager';
import type { VaultIndex } from './VaultScanner';

/** Notes lying directly in a system's folder that become planets; the rest form a belt. */
const NOTE_PLANETS = 6;

/** Order of planets from hot to cold, so systems look plausible. */
const ORBITAL_ZONE: Record<Archetype, number> = {
	volcanic: 0,
	cratered: 1,
	venusian: 2,
	desert: 3,
	terran: 4,
	oceanic: 5,
	jovian: 6,
	ringed: 7,
	iceGiant: 8,
	frozen: 9,
};
const BASE_RADIUS: Record<Archetype, number> = {
	volcanic: 0.68,
	cratered: 0.6,
	venusian: 0.92,
	desert: 0.78,
	terran: 1,
	oceanic: 1.08,
	jovian: 2.3,
	ringed: 1.95,
	iceGiant: 1.55,
	frozen: 0.72,
};

/** The real world each kind of planet is modelled on. */
const MODELS: Record<Archetype, BodyId> = {
	terran: 'earth',
	jovian: 'jupiter',
	desert: 'mars',
	ringed: 'saturn',
	cratered: 'mercury',
	iceGiant: 'neptune',
	venusian: 'venus',
	frozen: 'pluto',
	volcanic: 'io',
	oceanic: 'uranus',
};
const MODEL_TILT: Partial<Record<Archetype, number>> = { terran: 0.409, jovian: 0.055, desert: 0.44, ringed: 0.466, cratered: 0.001, iceGiant: 0.494, venusian: 0.046, oceanic: 1.706 };

/** Not used as examples for other galaxies: one is too rare, the other is home. */
const UNUSUAL: readonly GalaxyId[] = ['cartwheel', 'milkyWay'];

const SPECTRAL: readonly (readonly [string, number, number, number])[] = [
	// class, minimum and maximum temperature, weight
	['M', 2900, 3800, 20],
	['K', 3900, 5200, 24],
	['G', 5300, 6000, 24],
	['F', 6100, 7400, 15],
	['A', 7600, 9800, 10],
	['B', 11000, 22000, 5],
	['O', 30000, 38000, 2],
];

interface Folder {
	path: string;
	name: string;
	id: string;
	order: number;
	children: Folder[];
	files: FileEntry[];
	/** Folders in this subtree, including this one. */
	size: number;
}

/** Folders that share a body: complete subtrees, or a single folder whose children live elsewhere. */
interface Group {
	owner: Folder;
	whole: Folder[];
	alone: Folder[];
	size: number;
}

export function generateUniverse(index: VaultIndex, registry: ObjectRegistry, settings: CosmosSettings): CosmosModel {
	return new Generator(index, registry, settings).build();
}

class Generator {
	private readonly byId = new Map<string, CosmosNode>();
	private readonly byPath = new Map<string, string>();
	private readonly salt: number;
	private readonly root: Folder;
	private omitted = 0;

	constructor(
		private readonly index: VaultIndex,
		private readonly registry: ObjectRegistry,
		private readonly settings: CosmosSettings,
	) {
		this.salt = settings.generation === 'random' ? settings.randomSeed : 0;
		this.root = this.buildTree();
	}

	build(): CosmosModel {
		const metrics = this.measure();
		const { stage, reason } = decideStage(metrics, this.settings);
		const size = vaultSize(metrics, this.settings.notesPerFolder);
		let root: SceneNode;
		if (stage === 'solar') {
			root = this.system(this.root, this.descendants(this.root), true);
		} else if (stage === 'galaxy') {
			root = this.galaxy({ owner: this.root, whole: [this.root], alone: [], size: this.root.size }, true);
		} else if (stage === 'galaxies') {
			root = this.universe({ owner: this.root, whole: [this.root], alone: [], size: this.root.size }, false, galaxyLimit(this.root.size, false));
		} else if (stage === 'universe') {
			root = this.universe({ owner: this.root, whole: [this.root], alone: [], size: this.root.size }, true, galaxyLimit(size, true));
		} else {
			root = this.multiverse(size);
		}
		const counts: Record<BodyKind, number> = { blackhole: 0, multiverse: 0, universe: 0, cluster: 0, galaxy: 0, system: 0, planet: 0, moon: 0 };
		this.finish(root, null, counts);
		return { stage, reason, root, byId: this.byId, byPath: this.byPath, counts, omitted: this.omitted };
	}

	// --- Structure ---------------------------------------------------------------

	private buildTree(): Folder {
		const folders = new Map<string, Folder>();
		for (const entry of this.index.folders.values()) {
			const record = this.registry.folder(entry.path);
			folders.set(entry.path, {
				path: entry.path,
				name: entry.name,
				id: record?.id ?? `fo${hashString(entry.path).toString(36)}`,
				order: record?.order ?? 0,
				children: [],
				files: [],
				size: 1,
			});
		}
		for (const entry of this.index.folders.values()) {
			if (entry.parent !== null) folders.get(entry.parent)?.children.push(folders.get(entry.path) as Folder);
		}
		const room = Math.max(0, this.settings.maxObjects - folders.size);
		let files = [...this.index.files.values()];
		if (files.length > room) {
			this.omitted = files.length - room;
			files = files.sort((a, b) => b.mtime - a.mtime || (a.path < b.path ? -1 : 1)).slice(0, room);
		}
		for (const file of files) folders.get(file.parent)?.files.push(file);
		const order = (file: FileEntry): number => this.registry.file(file.path)?.order ?? 0;
		for (const folder of folders.values()) {
			folder.children.sort((a, b) => a.order - b.order);
			folder.files.sort((a, b) => order(a) - order(b));
		}
		const root = folders.get(ROOT) as Folder;
		const measure = (folder: Folder): number => (folder.size = folder.children.reduce((sum, child) => sum + measure(child), 1));
		measure(root);
		return root;
	}

	private measure(): VaultMetrics {
		const folders = this.index.folders.size - 1;
		let notes = 0;
		for (const file of this.index.files.values()) if (file.kind === 'note') notes++;
		const size = vaultSize({ folders, notes }, this.settings.notesPerFolder);
		const all: Group = { owner: this.root, whole: [this.root], alone: [], size: this.root.size };
		return {
			folders,
			notes,
			groups: {
				galaxies: this.split(all, galaxyLimit(size, false), 3).length,
				clusters: this.split(all, clusterLimit(this.root.size), 3).length,
				universes: this.split(all, universeLimit(this.root.size), universeMinimum(this.root.size)).length,
			},
		};
	}

	private descendants(folder: Folder): Folder[] {
		return folder.children.flatMap((child) => [child, ...this.descendants(child)]);
	}

	/**
	 * Divides a group along the folder structure until no part is larger than `limit`.
	 * Children smaller than `minimum` stay with their parent instead of standing alone.
	 */
	private split(group: Group, limit: number, minimum: number): Group[] {
		if (group.size <= limit) return [group];
		const parts: Group[] = [];
		const rest: Group = { owner: group.owner, whole: [], alone: [...group.alone], size: group.alone.length };
		const place = (folder: Folder): void => {
			if (folder.size >= minimum) parts.push(...this.split({ owner: folder, whole: [folder], alone: [], size: folder.size }, limit, minimum));
			else {
				rest.whole.push(folder);
				rest.size += folder.size;
			}
		};
		for (const folder of group.whole) {
			if (folder !== group.owner) place(folder);
			else {
				rest.alone.push(folder);
				rest.size += 1;
				folder.children.forEach(place);
			}
		}
		// A lone empty folder is not worth a galaxy of its own; let the first part take it in.
		const first = parts[0];
		const nothingThere = rest.whole.length === 0 && rest.alone.every((folder) => folder.files.length === 0);
		if (nothingThere && first) {
			first.alone.push(...rest.alone);
			first.size += rest.alone.length;
			return byAge(parts);
		}
		return byAge([rest, ...parts]);
	}

	/** Chooses which folders become stars and which become their planets. */
	private systemsOf(group: Group): SystemNode[] {
		const limit = this.settings.planetsPerSystem;
		const systems: SystemNode[] = [];
		const visit = (folder: Folder): void => {
			if (folder.size - 1 <= limit) {
				systems.push(this.system(folder, this.descendants(folder)));
				return;
			}
			this.addLoneSystem(folder, systems);
			folder.children.forEach(visit);
		};
		for (const folder of group.alone) this.addLoneSystem(folder, systems);
		group.whole.forEach(visit);
		// Oldest first: placement depends on what came before, so new systems must come last.
		const order = (system: SystemNode): number => this.registry.folder(system.source.path)?.order ?? 0;
		return systems.sort((a, b) => order(a) - order(b));
	}

	private addLoneSystem(folder: Folder, systems: SystemNode[]): void {
		// The vault itself is not a folder anyone made; it only needs a star when notes lie in it.
		if (folder.path !== ROOT || folder.files.length > 0) systems.push(this.system(folder, []));
	}

	// --- Bodies ------------------------------------------------------------------

	private rng(id: string, purpose: string): Random {
		return new Random(hashString(`${id}:${purpose}`, this.salt));
	}

	private base(id: string, name: string, source: Source, children: CosmosNode[]) {
		return { id, name, source, seed: hashString(id, this.salt) % 100000, parent: null, children, noteCount: 0, folderCount: 0, mtime: 0 };
	}

	private system(folder: Folder, planetFolders: Folder[], isHome = false): SystemNode {
		const rng = this.rng(folder.id, 'star');
		const [letter, low, high] = isHome ? (['G', 5400, 6000] as const) : rng.weighted(SPECTRAL.map((row) => [row, row[3]] as const));
		const temperature = rng.range(low, high);
		const activity: ActivityProfile = isHome
			? 'active'
			: rng.weighted([
					['quiet', 45],
					['active', 37],
					['highly active', 18],
				] as const);
		const giant = !isHome && (letter === 'M' || letter === 'K') && rng.next() < 0.3;
		const radius = (giant ? rng.range(9, 12) : 4.5 + Math.log2(temperature / 2500) * 1.6) * rng.range(0.92, 1.08);

		const notePlanets = isHome ? [] : folder.files.slice(0, NOTE_PLANETS);
		const planets = [...planetFolders.map((child) => this.folderPlanet(child)), ...notePlanets.map((file) => this.notePlanet(file))];
		const extent = this.arrangePlanets(planets, radius);
		const belt = folder.files.slice(notePlanets.length);
		const free = belt.map((file) => this.beltBody(file, extent, belt.length));
		const digit = clamp(Math.floor(9.99 - (9.99 * (temperature - low)) / (high - low)), 0, 9);
		return {
			...this.base(folder.id, folder.path === ROOT && !isHome ? 'Vault root' : folder.name, { type: 'folder', path: folder.path }, [...planets, ...free]),
			kind: 'system',
			traits: {
				temperature,
				spectralClass: `${letter}${digit}${giant ? 'III' : 'V'}`,
				radius,
				activity,
				position: [0, 0, 0],
				extent: free.reduce((far, body) => Math.max(far, body.traits.orbit.radius), extent),
			},
		};
	}

	private archetype(order: number, stream: string): Archetype {
		// Every run of ten contains each kind once, so neighbours rarely look alike.
		const block = Math.floor(order / ARCHETYPES.length);
		const kinds = [...ARCHETYPES];
		if (block > 0 || stream !== 'folder' || this.salt !== 0) {
			const rng = this.rng(stream, `block${block}`);
			for (let i = kinds.length - 1; i > 0; i--) {
				const j = Math.floor(rng.next() * (i + 1));
				[kinds[i], kinds[j]] = [kinds[j] as Archetype, kinds[i] as Archetype];
			}
		}
		return kinds[order % kinds.length] as Archetype;
	}

	private folderPlanet(folder: Folder): PlanetNode {
		// The vault root always takes the first place, so folders start counting after it.
		const archetype = this.archetype(Math.max(0, folder.order - 1), 'folder');
		const growth = clamp(0.88 + 0.085 * Math.log2(1 + folder.files.length), 0.88, 1.5);
		const planet = this.planet(folder.id, folder.name, { type: 'folder', path: folder.path }, archetype, BASE_RADIUS[archetype] * growth, folder.files);
		if (this.settings.planetModels === 'real' && this.salt === 0 && folder.order <= ARCHETYPES.length) {
			planet.traits.model = MODELS[archetype];
			// Its own axis, as in reality: nearly upright Jupiter, tilted Saturn, Uranus on its side
			planet.traits.tilt = MODEL_TILT[archetype] ?? planet.traits.tilt;
		}
		return planet;
	}

	private notePlanet(file: FileEntry): PlanetNode {
		const record = this.registry.file(file.path);
		const archetype = this.archetype(record?.order ?? 0, 'note');
		const id = record?.id ?? `fi${hashString(file.path).toString(36)}`;
		return this.planet(id, file.name, { type: 'file', path: file.path }, archetype, BASE_RADIUS[archetype] * sizeFactor(file.size), []);
	}

	private planet(id: string, name: string, source: Source, archetype: Archetype, size: number, files: FileEntry[]): PlanetNode {
		const rng = this.rng(id, 'planet');
		const radius = size * rng.range(0.9, 1.1);
		const rings = archetype === 'ringed' || (archetype === 'iceGiant' && rng.next() < 0.35);
		const start = rings ? 2.75 : 1.75;
		const crowding = Math.min(1, Math.pow(24 / Math.max(24, files.length), 0.3));
		const moons = files.map((file, i) => {
			const moonId = this.registry.file(file.path)?.id ?? `fi${hashString(file.path).toString(36)}`;
			const own = this.rng(moonId, 'moon');
			const distance = start + 0.55 * Math.sqrt(i) + own.range(0, 0.12);
			return this.moon(moonId, file, radius * 0.11 * sizeFactor(file.size) * crowding * own.range(0.8, 1.2), {
				radius: radius * distance,
				eccentricity: own.range(0, 0.04),
				inclination: this.moonInclination(own, rings),
				ascendingNode: own.next() * TAU,
				phase: i * 2.39996 + own.range(0, 0.5),
				speed: (TAU / 80) * Math.pow(distance / 2, -1.5),
			});
		});
		const extent = moons.reduce((far, body) => Math.max(far, body.traits.orbit.radius + body.traits.radius), radius * (rings ? 2.5 : 1.3));
		return {
			...this.base(id, name, source, moons),
			kind: 'planet',
			traits: {
				archetype,
				radius,
				extent,
				rings,
				tilt: archetype === 'ringed' ? rng.range(0.32, 0.5) : Math.abs(rng.gaussian()) * 0.28,
				spin: (TAU / rng.range(70, 160)) * (rng.next() < 0.12 ? -1 : 1),
				orbit: { radius: 0, eccentricity: rng.range(0, 0.03), inclination: 0, ascendingNode: rng.next() * TAU, phase: rng.next() * TAU, speed: 0 },
			},
		};
	}

	private moonInclination(rng: Random, rings: boolean): number {
		const mode = this.settings.moonDistribution;
		const spread = mode === 'flat' ? 0.015 : mode === 'swarm' ? 0.95 : rings ? 0.08 : 0.2;
		return rng.gaussian() * spread * (mode === 'flat' ? 1 : this.settings.inclination);
	}

	private beltBody(file: FileEntry, inner: number, count: number): MoonNode {
		const id = this.registry.file(file.path)?.id ?? `fi${hashString(file.path).toString(36)}`;
		const rng = this.rng(id, 'belt');
		const width = 5 + Math.sqrt(count) * 1.4;
		const radius = inner + 5 + width * rng.next();
		return this.moon(id, file, 0.17 * sizeFactor(file.size) * rng.range(0.75, 1.25), {
			radius,
			eccentricity: rng.range(0, 0.03),
			inclination: rng.gaussian() * 0.045 * this.settings.inclination,
			ascendingNode: rng.next() * TAU,
			phase: rng.next() * TAU,
			speed: planetSpeed(radius),
		});
	}

	private moon(id: string, file: FileEntry, radius: number, orbit: Orbit): MoonNode {
		const rng = this.rng(id, 'spin');
		return {
			...this.base(id, file.name, { type: 'file', path: file.path }, []),
			kind: 'moon',
			traits: { radius, orbit, spin: TAU / rng.range(50, 200), variant: Math.floor(rng.next() * 1024) },
		};
	}

	private arrangePlanets(planets: PlanetNode[], starRadius: number): number {
		const spacing = { compact: 0.6, natural: 1, wide: 1.9 }[this.settings.planetDistribution];
		const ordered = planets
			.map((planet, i) => ({ planet, i }))
			.sort((a, b) => ORBITAL_ZONE[a.planet.traits.archetype] - ORBITAL_ZONE[b.planet.traits.archetype] || a.i - b.i);
		let edge = starRadius * 2.2 + 3 * spacing;
		for (const { planet } of ordered) {
			const { traits } = planet;
			const orbit = traits.orbit;
			// Leave room for the ellipse, so neighbours can never touch.
			const near = edge + 2.2 * spacing + traits.extent;
			orbit.radius = near / (1 - orbit.eccentricity);
			orbit.inclination = this.rng(planet.id, 'inclination').gaussian() * 0.035 * this.settings.inclination;
			orbit.speed = planetSpeed(orbit.radius);
			edge = orbit.radius * (1 + orbit.eccentricity) + traits.extent + 0.05 * spacing * orbit.radius;
		}
		return edge;
	}

	// --- Larger scales --------------------------------------------------------------

	private galaxy(group: Group, main = false, home = false): GalaxyNode {
		const id = main ? 'galaxy-main' : `ga-${group.owner.id}`;
		const rng = this.rng(id, 'galaxy');
		const { model, form } = this.galaxyForm(rng, main || home);
		const systems = this.systemsOf(group);
		placeSystems(systems, form, (system) => this.rng(system.id, 'place'));
		return {
			...this.base(id, group.owner.name, { type: 'collection', path: group.owner.path }, systems),
			kind: 'galaxy',
			traits: {
				...form,
				model,
				radius: clamp(0.55 + 0.17 * Math.sqrt(systems.length), 0.7, 2.6) * (model ? clamp((GALAXIES[model].diameter / 100_000) ** 0.35, 0.7, 1.25) : 1),
				position: [0, 0, 0],
				axis: main ? [0, 1, 0] : rng.direction(),
			},
		};
	}

	/** The chosen real galaxy for the vault's main one; all others vary a random real example. */
	private galaxyForm(rng: Random, chosen: boolean): { model: GalaxyId | undefined; form: GalaxyForm } {
		const { galaxyStyle, homeGalaxy } = this.settings;
		if (chosen && homeGalaxy !== 'natural') return { model: homeGalaxy, form: { ...GALAXIES[homeGalaxy].form } };
		const type = galaxyStyle === 'mixed' ? rng.weighted([['spiral', 44], ['barred', 22], ['elliptical', 15], ['lenticular', 8], ['irregular', 11]] as const) : galaxyStyle;
		const examples = GALAXY_IDS.filter((id) => GALAXIES[id].form.type === type && !UNUSUAL.includes(id));
		const base = GALAXIES[rng.pick(examples)].form;
		const vary = (value: number, amount: number): number => value * rng.range(1 - amount, 1 + amount);
		return {
			model: undefined,
			form: {
				...base,
				arms: type === 'spiral' ? rng.weighted([[2, 5], [3, 2], [4, 3], [5, 1]] as const) : base.arms,
				pitch: vary(base.pitch, 0.35),
				bulge: vary(base.bulge, 0.4),
				dust: vary(base.dust, 0.35),
				warmth: clamp(base.warmth + rng.range(-0.2, 0.25), 0, 1),
				bar: vary(base.bar, 0.3),
				contrast: clamp(vary(base.contrast, 0.35), 0, 1),
				patchiness: clamp(base.patchiness + rng.range(-0.3, 0.3), 0.1, 1),
				starBirth: clamp(vary(base.starBirth, 0.5), 0, 1),
				lopsided: rng.next() < 0.3 ? rng.range(0.1, 0.6) : base.lopsided,
				companion: 0,
				jet: base.jet * (rng.next() < 0.3 ? 1 : 0),
			},
		};
	}

	private universe(group: Group, clustered: boolean, limit: number): UniverseNode {
		const id = `un-${group.owner.id}`;
		const rng = this.rng(id, 'universe');
		let children: CosmosNode[];
		let radius: number;
		if (clustered) {
			const clusters = this.split(group, clusterLimit(group.size), 3).map((part) => {
				const galaxies = this.split(part, limit, 3).map((piece) => this.galaxy(piece));
				const clusterId = `cl-${part.owner.id}`;
				const reach = spread(galaxies, 2.6, (galaxy) => this.rng(galaxy.id, 'place'), (galaxy) => galaxy.traits.radius);
				return {
					...this.base(clusterId, part.owner.name, { type: 'collection' as const, path: part.owner.path }, galaxies),
					kind: 'cluster' as const,
					traits: { position: [0, 0, 0] as Vec3, radius: reach },
				};
			});
			radius = spread(clusters, 13, (cluster) => this.rng(cluster.id, 'place'), (cluster) => cluster.traits.radius);
			for (const cluster of clusters)
				for (const galaxy of cluster.children as GalaxyNode[])
					galaxy.traits.position = add(galaxy.traits.position, cluster.traits.position);
			children = clusters;
		} else {
			const parts = this.split(group, limit, 3);
			const largest = Math.max(...parts.map((part) => part.size));
			const home = parts.findIndex((part) => part.size === largest);
			const galaxies = parts.map((part, i) => this.galaxy(part, false, i === home));
			radius = spread(galaxies, 3.4, (galaxy) => this.rng(galaxy.id, 'place'), (galaxy) => galaxy.traits.radius);
			children = galaxies;
		}
		return {
			...this.base(id, group.owner.name, { type: 'collection', path: group.owner.path }, children),
			kind: 'universe',
			traits: { radius, position: [0, 0, 0], hue: rng.next(), density: rng.range(0.6, 1.3) },
		};
	}

	private multiverse(size: number): SceneNode {
		const all: Group = { owner: this.root, whole: [this.root], alone: [], size: this.root.size };
		const parts = this.split(all, universeLimit(this.root.size), universeMinimum(this.root.size));
		const universes = parts.map((part) => this.universe(part, true, galaxyLimit(size, true)));
		const place = universes.map((node) => ({ node, traits: { position: [0, 0, 0] as Vec3 } }));
		const size3 = (node: UniverseNode): number => 3 + Math.cbrt(node.children.reduce((sum, c) => sum + c.children.length, 0)) * 0.9;
		spread(place, 13, ({ node }) => this.rng(node.id, 'place'), ({ node }) => size3(node));
		for (const { node, traits } of place) {
			node.traits.position = traits.position;
			node.traits.radius = size3(node);
		}
		return { ...this.base('multiverse', this.root.name, { type: 'collection', path: ROOT }, universes), kind: 'multiverse' };
	}

	/** Links parents, counts bodies and fills the lookup tables. */
	private finish(node: CosmosNode, parent: CosmosNode | null, counts: Record<BodyKind, number>): void {
		node.parent = parent;
		counts[node.kind]++;
		this.byId.set(node.id, node);
		const { source } = node;
		if (source.type !== 'collection') this.byPath.set(source.path, node.id);
		if (source.type === 'file') {
			const file = this.index.files.get(source.path);
			node.noteCount = 1;
			node.mtime = file?.mtime ?? 0;
			return;
		}
		node.folderCount = source.type === 'folder' && source.path !== ROOT ? 1 : 0;
		for (const child of node.children) {
			this.finish(child, node, counts);
			node.noteCount += child.noteCount;
			node.folderCount += child.folderCount;
			node.mtime = Math.max(node.mtime, child.mtime);
		}
	}
}

// --- Layout helpers ---------------------------------------------------------------

const galaxyLimit = (size: number, many: boolean): number => Math.max(many ? 14 : 10, Math.round(size * (many ? 0.03 : 0.22)));
const clusterLimit = (size: number): number => Math.max(20, Math.round(size * 0.2));
const universeLimit = (size: number): number => Math.max(100, Math.round(size * 0.4));
const universeMinimum = (size: number): number => Math.max(10, Math.round(size * 0.03));

/** 0.75 for an empty note up to about 2 for a very long one. */
const sizeFactor = (bytes: number): number => clamp(0.75 + 0.12 * Math.log2(1 + bytes / 400), 0.75, 2);

/** Kepler's third law, scaled so that an inner planet needs a few minutes for one orbit. */
const planetSpeed = (radius: number): number => (TAU / 420) * Math.pow(radius / 22, -1.5);

const byAge = (groups: Group[]): Group[] => groups.sort((a, b) => a.owner.order - b.owner.order);

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Positions depend on a system's own random numbers and on the systems found before it.
 * Adding one therefore never moves the others.
 */
function placeSystems(systems: SystemNode[], form: GalaxyForm, rngOf: (s: SystemNode) => Random): void {
	const placed: Vec3[] = [];
	systems.forEach((system, i) => {
		const rng = rngOf(system);
		const gap = 0.42 / Math.sqrt(i + 5);
		let best: Vec3 = [0, 0, 0];
		let bestGap = -1;
		for (let attempt = 0; attempt < 14 && bestGap < gap; attempt++) {
			const candidate = systemPosition(rng, form);
			const nearest = placed.reduce((min, other) => Math.min(min, distance(candidate, other)), Infinity);
			if (nearest > bestGap) {
				best = candidate;
				bestGap = nearest;
			}
		}
		placed.push(best);
		system.traits.position = best;
	});
}

function systemPosition(rng: Random, { type, arms, pitch, bar, ring, ringWidth }: GalaxyForm): Vec3 {
	if (type === 'elliptical') {
		const [x, y, z] = rng.direction();
		const r = 0.12 + 0.6 * Math.pow(rng.next(), 0.8);
		return [x * r, y * r * 0.6, z * r];
	}
	if (type === 'irregular') return [clamp(rng.gaussian() * 0.32, -0.8, 0.8), rng.gaussian() * 0.06, clamp(rng.gaussian() * 0.26, -0.8, 0.8)];
	// Ring galaxies keep most of their young systems in the ring.
	const inRing = ring > 0 && rng.next() < 0.6;
	const inner = Math.max(0.2, bar * 1.05);
	const r = inRing ? ring + rng.gaussian() * ringWidth * 0.5 : inner + (0.82 - inner) * Math.sqrt(rng.next());
	const onArm = type !== 'lenticular' && !inRing && rng.next() < 0.85;
	const angle = onArm ? armAngle(r, pitch) + (Math.floor(rng.next() * arms) * TAU) / arms + rng.gaussian() * 0.13 : rng.next() * TAU;
	return [Math.cos(angle) * r, rng.gaussian() * 0.008, Math.sin(angle) * r];
}

/** Fills space outwards from the centre without overlaps. Returns the radius that was needed. */
function spread<T extends { traits: { position: Vec3 } }>(items: T[], step: number, rngOf: (item: T) => Random, radiusOf: (item: T) => number): number {
	const placed: { position: Vec3; radius: number }[] = [];
	let reach = 1;
	items.forEach((item, i) => {
		const rng = rngOf(item);
		const radius = radiusOf(item);
		let position: Vec3 = [0, 0, 0];
		for (let attempt = 0; i > 0; attempt++) {
			const [x, y, z] = rng.direction();
			const r = step * Math.cbrt(i) * rng.range(0.75, 1.15) * (1 + attempt * 0.05);
			position = [x * r, y * r * 0.7, z * r];
			if (placed.every((other) => distance(other.position, position) > (other.radius + radius) * 1.35)) break;
		}
		placed.push({ position, radius });
		item.traits.position = position;
		reach = Math.max(reach, Math.hypot(...position) + radius);
	});
	return reach;
}
