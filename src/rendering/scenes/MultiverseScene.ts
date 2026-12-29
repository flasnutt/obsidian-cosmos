import { BackSide, Matrix4, Mesh, Scene, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';
import type { MultiverseNode, SceneNode, UniverseNode } from '../../types';
import { Random, clamp } from '../../utils/MathUtils';
import { Backdrop } from '../Backdrop';
import { CosmicWeb, type Knot } from '../CosmicWeb';
import { set } from '../TextureGenerator';
import { PREMULTIPLIED, pixelRadius } from '../PlanetRenderer';
import type { Frame, Layers } from '../Renderer';
import type { TextureGenerator } from '../TextureGenerator';
import { NEBULA_VERTEX } from '../shaders/nebula';
import { DITHER, NOISE } from '../shaders/noise';
import { enclose, type BodyView, type CosmosScene } from './CosmosScene';

const UNIT = 10;

/** A universe from outside: a sphere of space filled with its own cosmic web. */
const UNIVERSE_FRAGMENT = /* glsl */ `
varying vec3 vLocal, vEye;
uniform sampler3D uNoise; uniform int uSteps; uniform float uTime, uGain, uFade, uDensity, uScale; uniform vec3 uSeed, uThin, uDense;
${NOISE}
${DITHER}
void main() {
	vec3 d = normalize(vLocal - vEye);
	float b = dot(vEye, d), h = b * b - dot(vEye, vEye) + 1.0;
	if (h <= 0.0) discard;
	h = sqrt(h);
	float t0 = max(-b - h, 0.0), t1 = -b + h, dt = (t1 - t0) / float(uSteps), t = t0 + dt * dither(gl_FragCoord.xy);
	vec3 sum = vec3(0.0);
	for (int i = 0; i < uSteps; i++, t += dt) {
		vec3 p = vEye + d * t; float r = length(p);
		vec3 q = p * uScale + uSeed + uTime * 0.00008;
		vec3 w = q + (textureLod3(uNoise, q * 0.6).rbg - 0.5) * 0.10;
		vec4 a = textureLod3(uNoise, w), f = textureLod3(uNoise, w * 2.6 + 0.3);
		// Thin gas between the threads, which are drawn separately as points
		float body = smoothstep(1.0, 0.45, r + (a.r - 0.5) * 0.5);
		sum += (uThin * (0.10 + 0.9 * pow(saturate(a.g * 0.6 + f.g * 0.5 - 0.25), 2.5)) + uDense * pow(saturate(a.g * 0.7 + f.r * 0.45 - 0.45), 3.0)) * body * dt;
	}
	// Space ends softly, without the shine of a soap bubble.
	float rim = sqrt(max(1.0 - h * h, 0.0));
	sum += uThin * pow(rim, 14.0) * smoothstep(1.0, 0.97, rim) * 0.05;
	gl_FragColor = vec4(sum * uGain * uDensity, 0.5 * smoothstep(0.0, 0.7, h)) * uFade;
}`;

interface UniverseBody extends BodyView {
	node: UniverseNode;
	mesh: Mesh<SphereGeometry, ShaderMaterial>;
	web: CosmicWeb;
	inverse: Matrix4;
	presence: number;
	leaving: boolean;
}

export class MultiverseScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene() };
	readonly closest = 4;
	readonly centre = new Vector3();
	private span = 60;
	private readonly universes = new Map<string, UniverseBody>();
	private readonly backdrop: Backdrop;
	private readonly geometry = new SphereGeometry(1.03, 48, 32);

	constructor(
		public node: MultiverseNode,
		textures: TextureGenerator,
		private readonly noise: Texture,
	) {
		this.backdrop = new Backdrop(this.layers.back, { seed: node.seed, band: 0, stars: 0.05, galaxies: 1 }, textures);
		this.populate(true);
	}

	get radius(): number {
		return this.span;
	}

	get homeDistance(): number {
		return this.radius * 2.1;
	}

	get drawn(): number {
		return this.universes.size;
	}

	sync(node: SceneNode): void {
		if (node.kind !== 'multiverse') return;
		this.node = node;
		this.populate(false);
	}

	private populate(instant: boolean): void {
		const ids = new Set(this.node.children.map((child) => child.id));
		this.span = enclose((this.node.children as UniverseNode[]).map(({ traits }) => ({ position: new Vector3(...traits.position).multiplyScalar(UNIT), radius: traits.radius * UNIT })), this.centre);
		for (const universe of this.universes.values()) universe.leaving = !ids.has(universe.node.id);
		for (const child of this.node.children) {
			if (child.kind !== 'universe') continue;
			const known = this.universes.get(child.id);
			if (known) {
				known.node = child;
				continue;
			}
			this.universes.set(child.id, this.create(child, instant));
		}
	}

	private create(node: UniverseNode, instant: boolean): UniverseBody {
		const rng = new Random(node.seed + 17);
		const palettes: [number[], number[]][] = [
			[[0.20, 0.27, 0.52], [1, 0.80, 0.56]],
			[[0.36, 0.22, 0.40], [0.95, 0.74, 0.72]],
			[[0.14, 0.33, 0.38], [0.96, 0.90, 0.72]],
			[[0.42, 0.25, 0.16], [0.80, 0.88, 1]],
			[[0.26, 0.28, 0.34], [1, 0.92, 0.82]],
		];
		const [thin, dense] = palettes[Math.floor(node.traits.hue * palettes.length)] as [number[], number[]];
		const inverse = new Matrix4();
		const mesh = new Mesh(
			this.geometry,
			new ShaderMaterial({
				vertexShader: NEBULA_VERTEX,
				fragmentShader: UNIVERSE_FRAGMENT,
				side: BackSide,
				depthTest: false,
				uniforms: {
					uInverse: { value: inverse },
					uNoise: { value: this.noise },
					uSteps: { value: 40 },
					uTime: { value: 0 },
					uGain: { value: 1 },
					uFade: { value: 0 },
					uDensity: { value: node.traits.density },
					uScale: { value: rng.range(0.42, 0.62) },
					uSeed: { value: new Vector3(rng.next(), rng.next(), rng.next()) },
					uThin: { value: new Vector3(...thin) },
					uDense: { value: new Vector3(...dense) },
				},
				...PREMULTIPLIED,
			}),
		);
		const position = new Vector3(...node.traits.position).multiplyScalar(UNIT);
		mesh.position.copy(position);
		this.layers.volume.add(mesh);
		// A miniature of the web that is really inside
		const scale = (node.traits.radius * UNIT * 0.8) / this.innerRadius(node);
		const knots: Knot[] = node.children.flatMap((child) => (child.kind === 'cluster' ? [{ position: new Vector3(...child.traits.position).multiplyScalar(scale), radius: child.traits.radius * scale * 0.6 }] : []));
		const web = new CosmicWeb({ knots, radius: node.traits.radius * UNIT, seed: node.seed, hue: node.traits.hue, count: Math.round(clamp(180000 / this.node.children.length, 9000, 60000)), bounded: true });
		this.layers.main.add(web.points);
		return { node, mesh, web, inverse, position, radius: node.traits.radius * UNIT, weight: 50 + node.traits.radius, presence: instant ? 1 : 0, leaving: false };
	}

	/** The multiverse shows universes smaller than they are inside, so the inner size is measured. */
	private innerRadius(node: UniverseNode): number {
		return node.children.reduce((far, child) => (child.kind === 'cluster' ? Math.max(far, Math.hypot(...child.traits.position) + child.traits.radius) : far), 1);
	}

	update(frame: Frame): void {
		this.backdrop.update(frame);
		const goal = new Vector3();
		for (const [id, universe] of this.universes) {
			universe.presence = clamp(universe.presence + (universe.leaving ? -1 : 1) * frame.dt * 0.7, 0, 1);
			if (universe.leaving && universe.presence === 0) {
				universe.mesh.removeFromParent();
				universe.mesh.material.dispose();
				universe.web.dispose();
				this.universes.delete(id);
				continue;
			}
			const { traits } = universe.node;
			const ease = Math.min(1, frame.dt * 1.5);
			universe.position.lerp(goal.set(...traits.position).multiplyScalar(UNIT), ease);
			universe.radius += (traits.radius * UNIT - universe.radius) * ease;
			universe.mesh.position.copy(universe.position);
			universe.mesh.scale.setScalar(universe.radius);
			universe.mesh.rotation.y = -frame.clocks.galaxy * 0.0012;
			universe.web.points.position.copy(universe.position);
			universe.web.points.rotation.y = universe.mesh.rotation.y;
			universe.web.update(frame, universe.presence);
			universe.mesh.updateMatrixWorld();
			universe.inverse.copy(universe.mesh.matrixWorld).invert();
			const distance = universe.position.distanceTo(frame.camera.position);
			universe.mesh.renderOrder = 1e6 / (1 + distance);
			const share = clamp(pixelRadius(universe.radius, distance, frame) / (frame.pixelHeight * 0.3), 0.3, 1);
			set(universe.mesh.material, {
				uSteps: Math.round((frame.settings.disableExpensive ? 18 : frame.marchSteps) * share),
				uTime: frame.clocks.nebula,
				uGain: 0.42 * frame.settings.galaxyVisibility,
				uFade: universe.presence,
			});
		}
	}

	bodies(): Iterable<BodyView> {
		return this.universes.values();
	}

	find(id: string): BodyView | undefined {
		return this.universes.get(id);
	}

	dispose(): void {
		for (const { mesh, web } of this.universes.values()) {
			mesh.material.dispose();
			web.dispose();
		}
		this.geometry.dispose();
		this.backdrop.dispose();
	}
}
