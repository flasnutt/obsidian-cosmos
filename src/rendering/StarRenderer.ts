import {
	BackSide,
	BufferAttribute,
	Color,
	DynamicDrawUsage,
	Group,
	IcosahedronGeometry,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	DoubleSide,
	Matrix3,
	Mesh,
	ShaderMaterial,
	SphereGeometry,
	Vector2,
	Vector3,
	Vector4,
	type IUniform,
	type Texture,
} from 'three';
import type { SystemNode, Vec3 } from '../types';
import { Random, blackbody, clamp, hashString } from '../utils/MathUtils';
import { set } from './TextureGenerator';
import { PREMULTIPLIED, pixelRadius } from './PlanetRenderer';
import type { Frame } from './Renderer';
import { LIMITS, StellarActivity, flareLight, prominenceLight, type Ejection } from './StellarActivity';
import {
	CORONA_FRAGMENT,
	EJECTION_FRAGMENT,
	GLOW_FRAGMENT,
	MAX_ARCADES,
	STAR_FRAGMENT,
	STAR_VERTEX,
	THREAD_FRAGMENT,
	THREAD_VERTEX,
} from './shaders/star';

const CORONA_REACH = 3.4;
const THREADS = { low: 26, medium: 52, high: 84 };
const MAX_THREADS = MAX_ARCADES * THREADS.high;
const CORONA_STEPS = { low: 12, medium: 20, high: 32 };

/** Colour of a star as the eye would see it in a slightly saturated photograph. */
export function starTint(temperature: number): Color {
	const [r, g, b] = blackbody(temperature);
	// Sun-like stars are nearly white in space; solar observatories show them in warm tones, as here.
	const warmth = clamp((7000 - temperature) / 2600, 0, 1);
	return new Color(r, g * (1 - 0.30 * warmth), b * (1 - 0.68 * warmth));
}

/** A star in three dimensions: surface, corona, magnetic threads and ejections. */
export class StarBody {
	readonly group = new Group();
	readonly activity: StellarActivity;
	private readonly surface: Mesh<IcosahedronGeometry, ShaderMaterial>;
	private readonly corona: Mesh<SphereGeometry, ShaderMaterial>;
	private readonly glow: Mesh<SphereGeometry, ShaderMaterial>;
	private readonly threads: ThreadField;
	private readonly ejections: Mesh<SphereGeometry, ShaderMaterial>[];
	private readonly spots = Array.from({ length: LIMITS.regions }, () => new Vector4());
	private readonly flares = Array.from({ length: LIMITS.flares }, () => new Vector4());
	private readonly flareShapes = Array.from({ length: LIMITS.flares }, () => new Vector2());
	private readonly toStar = new Matrix3();
	readonly radius: number;

	constructor(
		node: SystemNode,
		noise: Texture,
	) {
		const { temperature, radius, activity } = node.traits;
		this.radius = radius;
		this.activity = new StellarActivity(node.seed, activity);
		const tint = starTint(temperature);
		const shared = {
			uTime: { value: 0 },
			uRadius: { value: radius },
			uSeed: { value: (node.seed % 613) * 0.37 },
			uTint: { value: new Vector3(tint.r, tint.g, tint.b) },
			uActivity: { value: 1 },
			uFade: { value: 1 },
			uSpots: { value: this.spots },
			uSpotCount: { value: 0 },
			uFlares: { value: this.flares },
			uFlareShape: { value: this.flareShapes },
			uFlareCount: { value: 0 },
		};
		this.surface = new Mesh(
			new IcosahedronGeometry(1, 48),
			new ShaderMaterial({ vertexShader: STAR_VERTEX, fragmentShader: STAR_FRAGMENT, uniforms: { ...shared, uDetail: { value: 2 }, uGain: { value: 1.25 } } }),
		);
		const shell = new SphereGeometry(CORONA_REACH * 1.03, 48, 32);
		const additive = { vertexShader: STAR_VERTEX, side: BackSide, ...PREMULTIPLIED } as const;
		this.corona = new Mesh(
			shell,
			new ShaderMaterial({
				...additive,
				fragmentShader: CORONA_FRAGMENT,
				uniforms: { ...shared, uOuter: { value: CORONA_REACH }, uSteps: { value: 24 }, uNoise: { value: noise }, uToStar: { value: this.toStar }, uGain: { value: 0.9 } },
			}),
		);
		this.glow = new Mesh(shell, new ShaderMaterial({ ...additive, fragmentShader: GLOW_FRAGMENT, uniforms: { ...shared, uOuter: { value: CORONA_REACH }, uGain: { value: 0.8 } } }));
		this.corona.renderOrder = this.glow.renderOrder = 5;
		this.threads = new ThreadField(shared);
		this.surface.add(this.threads.mesh);
		this.surface.scale.setScalar(radius);
		this.corona.scale.setScalar(radius);
		this.glow.scale.setScalar(radius);

		const ball = new SphereGeometry(1.03, 32, 20);
		this.ejections = Array.from({ length: LIMITS.ejections }, () => {
			const mesh = new Mesh(
				ball,
				new ShaderMaterial({
					...additive,
					fragmentShader: EJECTION_FRAGMENT,
					uniforms: {
						...shared,
						uSeed: { value: 0 },
						uCentre: { value: new Vector3() },
						uDir: { value: new Vector3() },
						uSize: { value: 1 },
						uLight: { value: 0 },
						uAge: { value: 0 },
						uGain: { value: 1.5 },
						uSteps: { value: 32 },
						uNoise: { value: noise },
					},
				}),
			);
			mesh.renderOrder = 6;
			mesh.visible = false;
			return mesh;
		});
		this.group.add(this.surface, this.corona, this.glow, ...this.ejections);
	}

	update(frame: Frame, fade: number): void {
		const { settings, clocks } = frame;
		const { activity } = this;
		activity.update(frame.starDt, settings);
		this.surface.rotation.y = clocks.starSpin * 0.012;
		this.surface.updateMatrixWorld();
		this.toStar.setFromMatrix4(this.surface.matrixWorld).multiplyScalar(1 / this.radius).transpose();

		activity.regions.forEach((region, i) => this.spots[i]?.set(...region.direction, region.size * region.strength));
		activity.flares.forEach((flare, i) => {
			this.flares[i]?.set(...flare.direction, flareLight(flare) * settings.flareIntensity);
			this.flareShapes[i]?.set(flare.size, flare.seed);
		});
		const cheap = settings.disableExpensive;
		const common = {
			uTime: clocks.star,
			uActivity: clamp(settings.stellarActivity, 0, 2) * { quiet: 0.45, active: 1, 'highly active': 1.5 }[activity.profile],
			uSpotCount: Math.min(activity.regions.length, LIMITS.regions),
			uFlareCount: Math.min(activity.flares.length, LIMITS.flares),
			uFade: fade,
		};
		set(this.surface.material, { ...common, uDetail: { low: 0, medium: 1, high: 2 }[settings.surfaceDetail] });
		this.corona.visible = !cheap;
		this.glow.visible = cheap;
		// Coronae of small, distant stars need fewer samples.
		const pixels = pixelRadius(this.radius, frame.camera.position.length(), frame);
		set(this.corona.material, { ...common, uSteps: Math.round(CORONA_STEPS[settings.coronaDetail] * clamp(pixels / 60, 0.4, 1)) });
		set(this.glow.material, { uFade: fade });

		this.threads.update(activity, frame, common, pixels);
		this.ejections.forEach((mesh, i) => this.placeEjection(mesh, activity.ejections[i], frame, fade));
	}

	private placeEjection(mesh: Mesh<SphereGeometry, ShaderMaterial>, ejection: Ejection | undefined, frame: Frame, fade: number): void {
		mesh.visible = ejection !== undefined;
		if (!ejection) return;
		const t = ejection.age / ejection.life;
		const direction = new Vector3(...ejection.direction).applyQuaternion(this.surface.quaternion);
		// Accelerates away from the surface, then coasts and thins out as it grows.
		const travelled = ejection.speed * ejection.age * (0.35 + 0.65 * Math.min(1, ejection.age / 10));
		const size = this.radius * (0.16 + ejection.width * travelled * 1.05);
		const centre = direction.clone().multiplyScalar(this.radius * (0.98 + travelled) + size * 0.2);
		mesh.position.copy(centre);
		mesh.scale.setScalar(size);
		const thinning = 1 / (1 + 1.6 * travelled * travelled);
		set(mesh.material, {
			uCentre: centre,
			uDir: direction,
			uSize: size,
			uSeed: ejection.seed,
			uAge: ejection.age,
			uLight: ejection.brightness * Math.min(1, ejection.age / 2.5) * (1 - t) ** 1.4 * thinning * 2.2,
			uSteps: Math.round(frame.marchSteps * 0.8),
			uFade: fade,
		});
	}

	dispose(): void {
		this.surface.geometry.dispose();
		this.corona.geometry.dispose();
		for (const mesh of [this.surface, this.corona, this.glow, ...this.ejections]) mesh.material.dispose();
		this.ejections[0]?.geometry.dispose();
		this.threads.dispose();
		this.group.removeFromParent();
	}
}

interface Arcade {
	slot: number;
	key: string;
}

/** Every loop, arch and curtain on a star, drawn together. */
class ThreadField {
	readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
	private readonly from = new InstancedBufferAttribute(new Float32Array(MAX_THREADS * 4), 4).setUsage(DynamicDrawUsage);
	private readonly to = new InstancedBufferAttribute(new Float32Array(MAX_THREADS * 4), 4).setUsage(DynamicDrawUsage);
	private readonly look = new InstancedBufferAttribute(new Float32Array(MAX_THREADS * 4), 4).setUsage(DynamicDrawUsage);
	private readonly arcades = Array.from({ length: MAX_ARCADES }, () => new Vector4());
	private readonly used = new Map<string, Arcade>();

	constructor(shared: Record<string, IUniform>) {
		const segments = 56;
		const strip = new Float32Array((segments + 1) * 4);
		const index: number[] = [];
		for (let i = 0; i <= segments; i++) {
			strip.set([i / segments, -1, i / segments, 1], i * 4);
			if (i < segments) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
		}
		const geometry = new InstancedBufferGeometry();
		geometry.setIndex(index);
		geometry.setAttribute('aStrip', new BufferAttribute(strip, 2));
		geometry.setAttribute('aFrom', this.from);
		geometry.setAttribute('aTo', this.to);
		geometry.setAttribute('aLook', this.look);
		geometry.instanceCount = MAX_THREADS;
		this.mesh = new Mesh(
			geometry,
			new ShaderMaterial({
				vertexShader: THREAD_VERTEX,
				fragmentShader: THREAD_FRAGMENT,
				side: DoubleSide,
				uniforms: { ...shared, uArcades: { value: this.arcades }, uPixel: { value: 0.001 }, uGain: { value: 1 } },
				...PREMULTIPLIED,
			}),
		);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 7;
	}

	update(activity: StellarActivity, frame: Frame, common: Record<string, unknown>, pixels: number): void {
		const { settings } = frame;
		const count = THREADS[settings.coronaDetail];
		const live = new Set<string>();
		for (const prominence of activity.prominences) {
			const key = `p${prominence.id}`;
			live.add(key);
			const slot = this.claim(key, (at) => this.weave(at, prominence.from, prominence.to, prominence.height, prominence.seed, prominence.shape === 'arch' ? 0 : 1));
			if (slot < 0) continue;
			const growth = 0.35 + 0.65 * Math.min(1, prominence.age / (prominence.life * 0.25));
			this.arcades[slot]?.set(prominenceLight(prominence), growth, prominence.erupting, 0);
		}
		// Hot loops stand over every active region and light up during flares.
		activity.regions.forEach((region) => {
			const key = `r${region.life.toFixed(3)}`;
			live.add(key);
			const slot = this.claim(key, (at) => {
				const east = new Vector3(0, 1, 0).cross(new Vector3(...region.direction)).normalize().multiplyScalar(region.size * 2.2);
				const centre = new Vector3(...region.direction);
				const a = centre.clone().sub(east).normalize();
				const b = centre.clone().addScaledVector(east, 1.6).normalize();
				this.weave(at, [a.x, a.y, a.z], [b.x, b.y, b.z], region.size * 2.6, region.life, 2);
			});
			if (slot < 0) return;
			let flash = 0;
			for (const flare of activity.flares) {
				const near = flare.direction[0] * region.direction[0] + flare.direction[1] * region.direction[1] + flare.direction[2] * region.direction[2];
				if (near > 0.985) flash += flareLight(flare) * settings.flareIntensity;
			}
			this.arcades[slot]?.set(region.strength * (0.30 * settings.stellarActivity + flash * 0.9), 0.6 + 0.4 * region.strength, 0, 0);
		});
		for (const [key, arcade] of this.used) {
			if (live.has(key)) continue;
			this.arcades[arcade.slot]?.set(0, 0, 0, 0);
			this.used.delete(key);
		}
		this.mesh.visible = pixels > 6;
		// Slots interleave their threads, so drawing fewer thins out every arcade evenly.
		this.mesh.geometry.instanceCount = MAX_ARCADES * count;
		set(this.mesh.material, {
			...common,
			uPixel: (2 * Math.tan((frame.camera.fov * Math.PI) / 360)) / frame.pixelHeight,
			uGain: 0.36 * Math.sqrt(THREADS.high / count),
		});
	}

	private claim(key: string, build: (slot: number) => void): number {
		const known = this.used.get(key);
		if (known) return known.slot;
		const taken = new Set([...this.used.values()].map((arcade) => arcade.slot));
		for (let slot = 0; slot < MAX_ARCADES; slot++) {
			if (taken.has(slot)) continue;
			this.used.set(key, { slot, key });
			build(slot);
			return slot;
		}
		return -1;
	}

	/** Lays the threads of one structure: kind 0 is an arch, 1 a curtain, 2 a fan of hot loops. */
	private weave(slot: number, from: Vec3, to: Vec3, height: number, seed: number, kind: 0 | 1 | 2): void {
		const rng = new Random(hashString(String(seed)));
		const a = new Vector3(...from);
		const b = new Vector3(...to);
		const across = a.clone().sub(b).cross(a.clone().add(b)).normalize();
		const span = a.distanceTo(b);
		const foot = new Vector3();
		for (let i = 0; i < THREADS.high; i++) {
			const at = i * MAX_ARCADES + slot;
			const start = a.clone();
			const end = b.clone();
			let h = height;
			let width: number;
			let light: number;
			if (kind === 1) {
				// Short, steep threads side by side along a gently curved line
				const u = rng.next();
				foot.copy(a).lerp(b, u).addScaledVector(across, Math.sin(u * 5 + seed) * 0.03 * span);
				const step = span * rng.range(0.05, 0.16);
				start.copy(foot);
				end.copy(b).sub(a).normalize().multiplyScalar(step).add(foot).addScaledVector(across, rng.gaussian() * 0.012);
				h *= rng.range(0.45, 1.1) * (0.55 + 0.45 * Math.sin(Math.PI * clamp(u * 1.1, 0, 1)));
				width = rng.range(0.003, 0.011);
				light = rng.range(0.25, 0.9);
			} else {
				const lane = rng.gaussian() * (kind === 2 ? 0.34 : 0.055) * span;
				const inset = kind === 2 ? rng.range(0, 0.36) : rng.range(-0.05, 0.10);
				start.lerp(b, inset).addScaledVector(across, lane + rng.gaussian() * 0.015);
				end.lerp(a, inset).addScaledVector(across, lane * rng.range(0.5, 1.2) + rng.gaussian() * 0.015);
				h *= (1 - inset * 1.7) * rng.range(kind === 2 ? 0.8 : 0.9, kind === 2 ? 1.12 : 1.05);
				width = kind === 2 ? rng.range(0.0008, 0.002) : 0.002 + 0.016 * rng.next() ** 2.2;
				light = kind === 2 ? rng.range(0.25, 0.8) : rng.range(0.2, 0.85);
			}
			start.normalize();
			end.normalize();
			this.from.setXYZW(at, start.x, start.y, start.z, slot);
			this.to.setXYZW(at, end.x, end.y, end.z, Math.max(h, 0.004));
			this.look.setXYZW(at, rng.next(), light, width, kind);
		}
		this.from.needsUpdate = this.to.needsUpdate = this.look.needsUpdate = true;
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}
