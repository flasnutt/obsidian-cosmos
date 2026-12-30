import { Scene, Vector3, type Texture } from 'three';
import type { MoonNode, PlanetNode, SceneNode, SystemNode } from '../../types';
import { Random } from '../../utils/MathUtils';
import { Backdrop } from '../Backdrop';
import { Glare, uncovered } from '../Glare';
import { createLight, MAX_OCCLUDERS, type LightUniforms } from '../Lighting';
import { NebulaBody, planNebulae, type NebulaPlan } from '../NebulaRenderer';
import { MoonField, OrbitLine, PlanetBody, SphereSet, pixelRadius } from '../PlanetRenderer';
import type { Frame, Layers } from '../Renderer';
import { StarBody, starTint } from '../StarRenderer';
import { skyFrame, type TextureGenerator } from '../TextureGenerator';
import type { BodyView, CosmosScene } from './CosmosScene';

/** How far away the nebulae of a system stand, in units of its size. */
const NEBULA_DISTANCE = 9;

export class SystemScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene(), front: new Scene() };
	readonly centre = new Vector3();
	private readonly spheres = new SphereSet();
	private readonly light: LightUniforms;
	private readonly star: StarBody;
	private readonly moons: MoonField;
	private readonly backdrop: Backdrop;
	private readonly planets = new Map<string, { body: PlanetBody; line: OrbitLine }>();
	private readonly nebulae: NebulaBody[];
	private readonly starView: BodyView;
	private readonly glare: Glare;
	private disposed = false;

	constructor(
		public node: SystemNode,
		private readonly textures: TextureGenerator,
		moonTextureSize: number,
		noise: Texture,
	) {
		const { temperature, radius } = node.traits;
		this.light = createLight(temperature, radius);
		this.star = new StarBody(node, noise);
		this.moons = new MoonField(this.spheres, this.light);
		this.backdrop = new Backdrop(this.layers.back, { seed: node.seed, band: 1, stars: 1, galaxies: 0.01 }, textures);
		this.layers.main.add(this.star.group, ...this.moons.objects);
		this.glare = new Glare(starTint(temperature));
		this.layers.front?.add(this.glare.mesh);
		this.starView = { node, position: new Vector3(), radius, weight: 100 };
		this.nebulae = this.surroundings().map(({ plan, direction, size }) => {
			const distance = this.radius * NEBULA_DISTANCE;
			const nebula = new NebulaBody(plan, noise, direction.multiplyScalar(distance), distance * size, 0.36);
			this.layers.volume.add(nebula.mesh);
			return nebula;
		});
		this.populate(true);
		void textures.moonMaps(moonTextureSize).then((maps) => {
			if (!this.disposed) this.moons.setMaps(maps);
		});
	}

	get radius(): number {
		return Math.max(this.node.traits.extent, this.node.traits.radius * 4);
	}

	get homeDistance(): number {
		return Math.max(this.radius * 1.32, this.node.traits.radius * 7);
	}

	get closest(): number {
		return this.node.traits.radius * 1.25;
	}

	get drawn(): number {
		return this.moons.drawn + this.planets.size + 1;
	}

	/** In a galaxy the nearest nebulae appear in their true direction; a lone system gets three of its own. */
	private surroundings(): { plan: NebulaPlan; direction: Vector3; size: number }[] {
		const rng = new Random(this.node.seed + 31);
		// Gas and dust gather in the band of the galaxy, so that is where nebulae appear in the sky.
		const { axis, core } = skyFrame(this.node.seed);
		const along = new Vector3().crossVectors(axis, core);
		const { parent } = this.node;
		if (parent?.kind === 'galaxy') {
			const here = new Vector3(...this.node.traits.position);
			const near = planNebulae(parent, 1.2, Date.now())
				.map((plan) => ({ plan, direction: new Vector3(...plan.position).sub(here) }))
				.sort((a, b) => a.direction.lengthSq() - b.direction.lengthSq())
				.slice(0, 3);
			if (near.length > 0) {
				return near.map(({ plan, direction }) => {
					const size = Math.min(0.42, Math.max(0.05, (plan.radius / Math.max(direction.length(), 0.02)) * 1.6)) * (plan.kind === 'planetary' ? 0.3 : 1);
					if (direction.lengthSq() < 1e-6) direction.set(...rng.direction());
					direction.normalize().addScaledVector(axis, -direction.dot(axis) * 0.85);
					return { plan, direction: direction.normalize(), size };
				});
			}
		}
		const angle = rng.next() * 6.28;
		return (['emission', 'reflection', 'dark', 'planetary'] as const).map((kind, i) => {
			const a = angle + i * 1.75;
			return {
				plan: { id: `${this.node.id}:${kind}`, kind, position: [0, 0, 0], radius: 1, seed: (this.node.seed + i * 101) % 9973 },
				direction: core.clone().multiplyScalar(Math.cos(a)).addScaledVector(along, Math.sin(a)).addScaledVector(axis, rng.range(-0.12, 0.12)).normalize(),
				size: { emission: 0.36, reflection: 0.24, dark: 0.34, planetary: 0.045 }[kind],
			};
		});
	}

	sync(node: SceneNode): void {
		if (node.kind !== 'system') return;
		this.node = node;
		this.starView.node = node;
		this.populate(false);
	}

	private populate(instant: boolean): void {
		const present = new Set<string>();
		const moonIds = new Set<string>();
		for (const child of this.node.children) {
			if (child.kind === 'planet') {
				present.add(child.id);
				const body = this.planet(child);
				for (const moon of child.children as MoonNode[]) {
					moonIds.add(moon.id);
					this.moons.add(moon, body, instant);
				}
			} else if (child.kind === 'moon') {
				moonIds.add(child.id);
				this.moons.add(child, null, instant);
			}
		}
		for (const [id, { body }] of this.planets) if (!present.has(id)) body.leave();
		this.moons.retain(moonIds);
	}

	private planet(node: PlanetNode): PlanetBody {
		const known = this.planets.get(node.id);
		if (known) {
			known.body.node = node;
			return known.body;
		}
		const body = new PlanetBody(node, this.spheres, this.textures, this.light);
		const line = new OrbitLine(body);
		this.layers.main.add(body.group, line.line);
		this.planets.set(node.id, { body, line });
		return body;
	}

	update(frame: Frame): void {
		const { settings } = frame;
		this.light.uAmbient.value = settings.ambient;
		this.backdrop.update(frame);
		let nearest: PlanetBody | null = null;
		let best = Infinity;
		for (const [id, { body, line }] of this.planets) {
			body.update(frame);
			line.update(frame);
			if (body.gone) {
				body.dispose();
				line.dispose();
				this.planets.delete(id);
				continue;
			}
			const distance = body.position.distanceTo(frame.camera.position) / body.node.traits.radius;
			if (distance < best) {
				best = distance;
				nearest = body;
			}
		}
		this.moons.update(frame, [...this.planets.values()].map(({ body }) => body), this.planets.size);
		// Only moons of the planet in view can cast a shadow anyone would notice.
		const occluders = settings.shadows === 'full' && nearest && best < 60 ? this.moons.occluders(nearest).slice(0, MAX_OCCLUDERS) : [];
		occluders.forEach((moon, i) => this.light.uOccluders.value[i]?.set(moon.position.x, moon.position.y, moon.position.z, moon.node.traits.radius));
		this.light.uOccluderCount.value = occluders.length;
		this.star.update(frame, 1);
		const { position } = frame.camera;
		const bodies = [...this.planets.values()].map(({ body }) => ({ position: body.position, radius: body.node.traits.radius }));
		const { radius } = this.starView;
		this.glare.update(frame, this.starView.position, pixelRadius(radius, position.length(), frame), uncovered(position, radius, bodies), 0.55);
		for (const nebula of this.nebulae) nebula.update(frame);
	}

	*bodies(): Iterable<BodyView> {
		yield this.starView;
		for (const { body } of this.planets.values()) yield { node: body.node, position: body.position, radius: body.node.traits.radius, weight: 50 + body.node.traits.radius };
		for (const moon of this.moons.moons.values()) yield { node: moon.node, position: moon.position, radius: moon.node.traits.radius, weight: moon.node.traits.radius };
	}

	find(id: string): BodyView | undefined {
		if (id === this.node.id) return this.starView;
		const planet = this.planets.get(id)?.body;
		if (planet) return { node: planet.node, position: planet.position, radius: planet.node.traits.radius, weight: 50 };
		const moon = this.moons.moons.get(id);
		return moon && { node: moon.node, position: moon.position, radius: moon.node.traits.radius, weight: 1 };
	}

	dispose(): void {
		this.disposed = true;
		for (const { body, line } of this.planets.values()) {
			body.dispose();
			line.dispose();
		}
		for (const nebula of this.nebulae) nebula.dispose();
		this.moons.dispose();
		this.star.dispose();
		this.glare.dispose();
		this.backdrop.dispose();
		this.spheres.dispose();
	}
}
