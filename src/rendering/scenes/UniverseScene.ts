import { Scene, Vector3 } from 'three';
import type { GalaxyNode, SceneNode, UniverseNode } from '../../types';
import { Backdrop } from '../Backdrop';
import { CosmicWeb } from '../CosmicWeb';
import { GalaxyField } from '../GalaxyRenderer';
import type { Frame, Layers } from '../Renderer';
import type { TextureGenerator } from '../TextureGenerator';
import { enclose, type BodyView, type CosmosScene } from './CosmosScene';

/** World units per galaxy radius unit of the model. */
const UNIT = 10;

/** Galaxies in space: a loose group, or clusters strung along the filaments of the cosmic web. */
export class UniverseScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene() };
	readonly closest = 2;
	readonly centre = new Vector3();
	private span = 1;
	private readonly field: GalaxyField;
	private readonly backdrop: Backdrop;
	private web: CosmicWeb | null = null;
	private webKey = '';
	private clusters: BodyView[] = [];

	constructor(
		public node: UniverseNode,
		textures: TextureGenerator,
	) {
		this.field = new GalaxyField(textures, UNIT);
		this.backdrop = new Backdrop(this.layers.back, { seed: node.seed, band: 0, stars: 0.16, galaxies: 0.92 }, textures);
		this.layers.volume.add(this.field.mesh);
		this.populate(true);
	}

	get radius(): number {
		return this.span;
	}

	get homeDistance(): number {
		return this.radius * 2.45;
	}

	get drawn(): number {
		return this.field.galaxies.size;
	}

	sync(node: SceneNode): void {
		if (node.kind !== 'universe') return;
		this.node = node;
		this.populate(false);
	}

	private populate(instant: boolean): void {
		const galaxies: GalaxyNode[] = [];
		this.clusters = [];
		for (const child of this.node.children) {
			if (child.kind === 'galaxy') galaxies.push(child);
			if (child.kind !== 'cluster') continue;
			galaxies.push(...(child.children as GalaxyNode[]));
			this.clusters.push({ node: child, position: new Vector3(...child.traits.position).multiplyScalar(UNIT), radius: child.traits.radius * UNIT, weight: 200 });
		}
		this.field.sync(galaxies, instant);
		this.span = enclose(galaxies.map(({ traits }) => ({ position: new Vector3(...traits.position).multiplyScalar(UNIT), radius: traits.radius * UNIT })), this.centre);
		const key = this.clusters.map((cluster) => cluster.position.toArray().map(Math.round).join()).join(';');
		if (key === this.webKey) return;
		this.webKey = key;
		this.web?.dispose();
		this.web = this.clusters.length > 0 ? new CosmicWeb({ knots: this.clusters, radius: this.radius, seed: this.node.seed, hue: this.node.traits.hue, count: 140000, bounded: false }) : null;
		if (this.web) this.layers.back.add(this.web.points);
	}

	update(frame: Frame): void {
		this.backdrop.update(frame);
		this.field.update(frame);
		this.web?.update(frame);
	}

	*bodies(): Iterable<BodyView> {
		for (const galaxy of this.field.galaxies.values()) yield this.view(galaxy);
		// A cluster is an area rather than an object: labelled, but not in the way of its galaxies.
		for (const cluster of this.clusters) yield { ...cluster, radius: 0.01 };
	}

	private view(galaxy: { node: GalaxyNode; position: Vector3 }): BodyView {
		return { node: galaxy.node, position: galaxy.position, radius: galaxy.node.traits.radius * UNIT * 0.7, weight: 20 + galaxy.node.traits.radius };
	}

	find(id: string): BodyView | undefined {
		const galaxy = this.field.galaxies.get(id);
		return galaxy ? this.view(galaxy) : this.clusters.find((cluster) => cluster.node.id === id);
	}

	dispose(): void {
		this.field.dispose();
		this.backdrop.dispose();
		this.web?.dispose();
	}
}
