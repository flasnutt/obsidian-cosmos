import { BackSide, Matrix4, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';
import type { GalaxyNode, SystemNode, Vec3 } from '../types';
import { Random, armAngle, clamp, hashString, smoothstep } from '../utils/MathUtils';
import { set } from './TextureGenerator';
import { PREMULTIPLIED, pixelRadius } from './PlanetRenderer';
import type { Frame } from './Renderer';
import { NEBULA_FRAGMENT, NEBULA_VERTEX } from './shaders/nebula';

export const NEBULA_KINDS = ['emission', 'reflection', 'dark', 'planetary', 'remnant'] as const;
export type NebulaKind = (typeof NEBULA_KINDS)[number];

export interface NebulaPlan {
	id: string;
	kind: NebulaKind;
	position: Vec3;
	radius: number;
	seed: number;
}

/** Colours stay close to calibrated narrow-band and broadband photographs. */
const TINTS: Record<NebulaKind, [Vec3, Vec3][]> = {
	// outer tint, tint near the star
	emission: [
		[[1, 0.20, 0.22], [0.42, 0.66, 0.70]],
		[[0.95, 0.27, 0.34], [0.78, 0.58, 0.62]],
		[[0.90, 0.30, 0.18], [0.34, 0.62, 0.72]],
	],
	reflection: [
		[[0.24, 0.40, 0.86], [0.56, 0.70, 1]],
		[[0.34, 0.46, 0.80], [0.74, 0.80, 0.95]],
	],
	dark: [[[0.52, 0.30, 0.19], [0.62, 0.42, 0.30]]],
	planetary: [
		[[0.95, 0.27, 0.20], [0.24, 0.72, 0.70]],
		[[0.90, 0.42, 0.22], [0.30, 0.58, 0.86]],
	],
	remnant: [
		[[0.98, 0.27, 0.19], [0.24, 0.62, 0.74]],
		[[0.86, 0.38, 0.24], [0.42, 0.55, 0.92]],
	],
};
const GAIN: Record<NebulaKind, number> = { emission: 1.5, reflection: 1.35, dark: 0.7, planetary: 0.5, remnant: 0.7 };

const DAY = 86400000;

/**
 * Nebulae stand where they would in a galaxy and say something about the vault: gas glows
 * around folders with recent work, dust gathers around empty ones, and shells of old
 * stars mark folders nobody has touched for a long time.
 */
export function planNebulae(galaxy: GalaxyNode, density: number, now: number, limit = 30): NebulaPlan[] {
	const { type, starBirth, dust, arms, pitch, ring, ringWidth, bar } = galaxy.traits;
	// Ellipticals ran out of cold gas long ago.
	if (type === 'elliptical' && ring === 0) return [];
	const plans: NebulaPlan[] = [];
	const add = (rng: Random, id: string, weights: Record<NebulaKind, number>, [x, y, z]: Vec3, beside: number): void => {
		const kind = rng.weighted(NEBULA_KINDS.map((name) => [name, weights[name]] as const));
		const radius = rng.range(0.016, 0.040) * { emission: 1, reflection: 0.7, dark: 1.1, planetary: 0.3, remnant: 0.5 }[kind];
		const shift = (): number => rng.range(-beside, beside) * radius;
		plans.push({ id, kind, position: [x + shift(), y + shift() * 0.3, z + shift()], radius, seed: hashString(id) % 9973 });
	};
	const systems = galaxy.children.filter((child): child is SystemNode => child.kind === 'system');
	const chance = clamp((0.30 + 2.2 / (systems.length + 4)) * density, 0, 0.95) * (type === 'lenticular' ? 0.4 : 1);
	for (const system of systems) {
		if (plans.length >= limit * 0.6) break;
		const rng = new Random(hashString(`${system.id}:nebula`));
		if (rng.next() > chance) continue;
		const age = system.noteCount === 0 ? null : (now - system.mtime) / DAY;
		const weights: Record<NebulaKind, number> =
			age === null
				? { emission: 0.5, reflection: 1, dark: 5, planetary: 0.5, remnant: 1 }
				: age < 30
					? { emission: 6, reflection: 3, dark: 1, planetary: 1, remnant: 1 }
					: age < 365
						? { emission: 2, reflection: 4, dark: 2, planetary: 2, remnant: 1 }
						: { emission: 0.5, reflection: 1, dark: 2, planetary: 4, remnant: 4 };
		add(rng, system.id, weights, system.traits.position, 0.8);
	}
	// More gas where the galaxy itself keeps it: along the crests of the arms and in rings.
	const rng = new Random(hashString(`${galaxy.id}:gas`));
	const free = Math.min(limit - plans.length, Math.round(16 * density * (0.25 + starBirth)));
	for (let i = 0; i < free; i++) {
		const r = ring > 0 ? ring + rng.gaussian() * ringWidth * 0.5 : Math.max(0.2, bar * 1.1) + 0.55 * rng.next();
		const a = ring > 0 || type === 'irregular' ? rng.next() * 6.283 : armAngle(r, pitch) - 0.10 + (Math.floor(rng.next() * arms) * 6.283) / arms + rng.gaussian() * 0.05;
		add(rng, `${galaxy.id}:${i}`, { emission: 5 * starBirth, reflection: 2, dark: 2.5 * dust, planetary: 0.2, remnant: 0.6 }, [Math.cos(a) * r, rng.gaussian() * 0.003, Math.sin(a) * r], 0);
	}
	return plans;
}

/** One volumetric nebula. */
export class NebulaBody {
	readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
	private readonly inverse = new Matrix4();
	private presence = 0;
	leaving = false;
	private static shared: { geometry: SphereGeometry; users: number } | null = null;

	constructor(
		readonly plan: NebulaPlan,
		noise: Texture,
		position: Vector3,
		readonly radius: number,
		private readonly light = 1,
		/** Part of a galaxy's disc rather than a view from inside a system. */
		private readonly embedded = false,
	) {
		const rng = new Random(plan.seed * 7 + 3);
		const [outer, inner] = rng.pick(TINTS[plan.kind]);
		NebulaBody.shared ??= { geometry: new SphereGeometry(1.04, 32, 20), users: 0 };
		NebulaBody.shared.users++;
		this.mesh = new Mesh(
			NebulaBody.shared.geometry,
			new ShaderMaterial({
				vertexShader: NEBULA_VERTEX,
				fragmentShader: NEBULA_FRAGMENT,
				side: BackSide,
				depthTest: false,
				uniforms: {
					uInverse: { value: this.inverse },
					uNoise: { value: noise },
					uKind: { value: NEBULA_KINDS.indexOf(plan.kind) },
					uSteps: { value: 40 },
					uDetail: { value: 2 },
					uTime: { value: 0 },
					uDensity: { value: 1 },
					uGain: { value: 1 },
					uDust: { value: 1 },
					uSaturation: { value: 0.8 },
					uFade: { value: 0 },
					uSeed: { value: new Vector3(rng.next() * 9, rng.next() * 9, rng.next() * 9) },
					uShape: { value: plan.kind === 'planetary' ? new Vector3(rng.range(0.1, 0.9), rng.range(0, 0.16), 0) : new Vector3(rng.range(0.8, 1.3), rng.range(0.8, 1.3), rng.range(0.8, 1.3)) },
					uTintA: { value: new Vector3(...outer) },
					uTintB: { value: new Vector3(...inner) },
					uStar: { value: new Vector3(rng.range(-0.2, 0.2), rng.range(-0.15, 0.15), rng.range(-0.2, 0.2)) },
				},
				...PREMULTIPLIED,
			}),
		);
		this.mesh.position.copy(position);
		// Clouds in a galaxy lie flat in its disc and are drawn out along the arms.
		if (embedded) this.mesh.rotation.set(0, -Math.atan2(position.z, position.x) - 1.3, 0);
		else this.mesh.rotation.set(rng.range(0, 6), rng.range(0, 6), rng.range(0, 6));
		const cloud = plan.kind === 'emission' || plan.kind === 'reflection' || plan.kind === 'dark';
		this.mesh.scale.set(radius * (cloud ? rng.range(1, 1.35) * (embedded ? 1.5 : 1) : 1), radius * (cloud ? rng.range(0.7, 1) * (embedded ? 0.55 : 1) : 1), radius);
	}

	get gone(): boolean {
		return this.leaving && this.presence <= 0;
	}

	update(frame: Frame): void {
		const { settings } = frame;
		this.presence = clamp(this.presence + (this.leaving ? -1 : 1) * frame.dt * 0.6, 0, 1);
		this.mesh.updateMatrixWorld();
		this.inverse.copy(this.mesh.matrixWorld).invert();
		const centre = new Vector3().setFromMatrixPosition(this.mesh.matrixWorld);
		const distance = frame.camera.position.distanceTo(centre);
		const pixels = pixelRadius(this.radius, distance, frame);
		this.mesh.visible = settings.nebulaVisibility > 0 && pixels > (this.embedded ? 9 : 1.5);
		// Far first, so nearer clouds cover those behind them.
		this.mesh.renderOrder = 10 + 1000 / (1 + distance);
		const detail = { low: 0, medium: 1, high: 2 }[settings.nebulaDetail];
		const bias = { aggressive: 0.7, balanced: 1, detailed: 1.4 }[settings.levelOfDetail];
		const share = clamp((pixels / (frame.pixelHeight * 0.32)) * bias, 0.4, 1);
		set(this.mesh.material, {
			uSteps: Math.round((settings.disableExpensive ? 14 : frame.marchSteps) * share),
			uDetail: settings.disableExpensive || pixels < 10 ? 0 : pixels < 28 ? Math.min(detail, 1) : detail,
			uTime: frame.clocks.nebula,
			uDensity: 0.75 + 0.35 * settings.nebulaDensity,
			uGain: GAIN[this.plan.kind] * settings.nebulaVisibility * this.light,
			uDust: settings.darkDust,
			uSaturation: settings.nebulaColor * (this.embedded ? 0.8 : 0.85),
			// From afar a nebula is just a bright knot of its galaxy, which the galaxy already shows.
			uFade: this.presence * (this.embedded ? smoothstep(9, 46, pixels) : 1),
		});
	}

	dispose(): void {
		this.mesh.material.dispose();
		this.mesh.removeFromParent();
		if (NebulaBody.shared && --NebulaBody.shared.users === 0) {
			NebulaBody.shared.geometry.dispose();
			NebulaBody.shared = null;
		}
	}
}
