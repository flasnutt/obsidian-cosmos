import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, Points, Scene, ShaderMaterial, Vector3, type Texture } from 'three';
import type { GalaxyNode, SceneNode, SystemNode } from '../../types';
import { GALAXIES } from '../../data/galaxies';
import { clamp } from '../../utils/MathUtils';
import { Backdrop } from '../Backdrop';
import { set } from '../TextureGenerator';
import { GalaxyBody } from '../GalaxyRenderer';
import { NebulaBody, planNebulae } from '../NebulaRenderer';
import type { Frame, Layers } from '../Renderer';
import { starTint } from '../StarRenderer';
import type { TextureGenerator } from '../TextureGenerator';
import type { BodyView, CosmosScene } from './CosmosScene';

/** Scene units for a galaxy as wide as the Milky Way. */
const DISC = 100;

interface SystemStar extends BodyView {
	node: SystemNode;
	local: Vector3;
	presence: number;
	leaving: boolean;
}

export class GalaxyScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene(), sharp: true };
	readonly centre = new Vector3();
	/** Radius of the disc. Real galaxies differ widely in size, and so does the journey through them. */
	readonly radius: number;
	readonly homeDistance: number;
	readonly closest = 1.2;
	private readonly turning = [new Group(), new Group()] as const;
	private readonly galaxy: GalaxyBody;
	private readonly backdrop: Backdrop;
	private readonly systems = new Map<string, SystemStar>();
	private readonly nebulae = new Map<string, NebulaBody>();
	private readonly points: Points<BufferGeometry, ShaderMaterial>;
	private capacity = 0;
	private density = -1;

	constructor(
		public node: GalaxyNode,
		textures: TextureGenerator,
		private readonly noise: Texture,
	) {
		const { model } = node.traits;
		this.radius = DISC * (model ? clamp(Math.sqrt(GALAXIES[model].diameter / 100_000), 0.55, 1.4) : 1);
		this.homeDistance = this.radius * 2.35;
		this.galaxy = new GalaxyBody(node, textures, noise, this.radius);
		this.backdrop = new Backdrop(this.layers.back, { seed: node.seed, band: 0, stars: 0.35, galaxies: 0.35 }, textures);
		this.turning[0].add(this.galaxy.stars);
		this.turning[1].add(this.galaxy.mesh);
		this.layers.main.add(this.turning[0]);
		this.layers.volume.add(this.turning[1]);
		this.points = new Points(
			new BufferGeometry(),
			new ShaderMaterial({
				blending: AdditiveBlending,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				uniforms: { uPixels: { value: 1 }, uScale: { value: 1 } },
				vertexShader: /* glsl */ `attribute vec4 aColor; attribute float aSize; varying vec3 vColor; varying float vPx; uniform float uPixels, uScale;
void main() {
	vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v;
	float px = aSize * uPixels / max(-v.z, 0.01);
	float shown = clamp(px, 1.5 * uScale, 60.0 * uScale); vPx = shown;
	gl_PointSize = min(shown * 9.0, 512.0); vColor = aColor.rgb * aColor.a;
}`,
				fragmentShader: /* glsl */ `varying vec3 vColor; varying float vPx;
void main() {
	float r = length(gl_PointCoord * 2.0 - 1.0) * 4.5; if (r > 4.5) discard;
	float disc = smoothstep(1.15, 0.75, r), glow = 0.16 / (0.35 + r * r) * smoothstep(4.5, 1.5, r);
	gl_FragColor = vec4(mix(vColor, vec3(1.0), disc * 0.55) * disc * 4.5 + vColor * glow * 1.7, 1.0);
}`,
			}),
		);
		this.points.frustumCulled = false;
		this.layers.main.add(this.points);
		this.populate(true);
	}

	get drawn(): number {
		return this.systems.size + this.nebulae.size;
	}

	sync(node: SceneNode): void {
		if (node.kind !== 'galaxy') return;
		this.node = node;
		this.density = -1;
		this.populate(false);
	}

	private populate(instant: boolean): void {
		const ids = new Set(this.node.children.map((child) => child.id));
		for (const star of this.systems.values()) star.leaving = !ids.has(star.node.id);
		for (const child of this.node.children) {
			if (child.kind !== 'system') continue;
			const local = new Vector3(...child.traits.position).multiplyScalar(this.radius);
			const known = this.systems.get(child.id);
			if (known) {
				known.node = child;
				known.local = local;
			} else {
				// Picking uses a slightly larger radius than the drawn disc.
				this.systems.set(child.id, { node: child, local, position: local.clone(), radius: 0.16 + child.traits.radius * 0.022, weight: 10 + Math.log2(1 + child.noteCount), presence: instant ? 1 : 0, leaving: false });
			}
		}
		if (this.systems.size > this.capacity) {
			this.capacity = Math.ceil(this.systems.size * 1.5);
			this.points.geometry.dispose();
			const geometry = new BufferGeometry();
			geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.capacity * 3), 3).setUsage(DynamicDrawUsage));
			geometry.setAttribute('aColor', new BufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(DynamicDrawUsage));
			geometry.setAttribute('aSize', new BufferAttribute(new Float32Array(this.capacity), 1).setUsage(DynamicDrawUsage));
			this.points.geometry = geometry;
		}
	}

	private growNebulae(density: number): void {
		this.density = density;
		const plans = planNebulae(this.node, density, Date.now());
		const wanted = new Set(plans.map((plan) => `${plan.id}:${plan.kind}`));
		for (const [key, nebula] of this.nebulae) if (!wanted.has(key)) nebula.leaving = true;
		for (const plan of plans) {
			const key = `${plan.id}:${plan.kind}`;
			if (this.nebulae.has(key)) continue;
			const nebula = new NebulaBody(plan, this.noise, new Vector3(...plan.position).multiplyScalar(this.radius), plan.radius * this.radius, 1, true);
			this.turning[1].add(nebula.mesh);
			this.nebulae.set(key, nebula);
		}
	}

	update(frame: Frame): void {
		const angle = -frame.clocks.galaxy * 0.0035;
		for (const group of this.turning) {
			group.rotation.y = angle;
			group.updateMatrixWorld();
		}
		this.backdrop.update(frame);
		this.galaxy.update(frame, frame.focus);
		if (this.density !== frame.settings.nebulaDensity) this.growNebulae(frame.settings.nebulaDensity);
		for (const [key, nebula] of this.nebulae) {
			nebula.update(frame);
			if (nebula.gone) {
				nebula.dispose();
				this.nebulae.delete(key);
			}
		}

		const position = this.points.geometry.getAttribute('position') as BufferAttribute;
		const color = this.points.geometry.getAttribute('aColor') as BufferAttribute;
		const size = this.points.geometry.getAttribute('aSize') as BufferAttribute;
		const up = new Vector3(0, 1, 0);
		let count = 0;
		for (const [id, star] of this.systems) {
			star.presence = clamp(star.presence + (star.leaving ? -1 : 1) * frame.dt * 0.9, 0, 1);
			if (star.leaving && star.presence === 0) {
				this.systems.delete(id);
				continue;
			}
			star.position.copy(star.local).applyAxisAngle(up, angle);
			const tint = starTint(star.node.traits.temperature);
			position.setXYZ(count, star.position.x, star.position.y, star.position.z);
			color.setXYZW(count, tint.r, tint.g, tint.b, star.presence);
			size.setX(count, star.radius * 0.8);
			count++;
		}
		for (const attribute of [position, color, size]) attribute.needsUpdate = true;
		this.points.geometry.setDrawRange(0, count);
		set(this.points.material, { uPixels: frame.pixelHeight / Math.tan((frame.camera.fov * Math.PI) / 360) / 2, uScale: Math.max(0.8, frame.pixelHeight / 1000) });
	}

	bodies(): Iterable<BodyView> {
		return this.systems.values();
	}

	find(id: string): BodyView | undefined {
		return this.systems.get(id);
	}

	dispose(): void {
		for (const nebula of this.nebulae.values()) nebula.dispose();
		this.galaxy.dispose();
		this.backdrop.dispose();
		this.points.geometry.dispose();
		this.points.material.dispose();
	}
}
