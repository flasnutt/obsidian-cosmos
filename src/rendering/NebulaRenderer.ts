import { BackSide, Matrix4, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';
import type { GalaxyNode, SystemNode, Vec3 } from '../types';
import { Random, clamp, hashString } from '../utils/MathUtils';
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
const GAIN: Record<NebulaKind, number> = { emission: 2.6, reflection: 2.4, dark: 1.2, planetary: 0.95, remnant: 1.5 };

const DAY = 86400000;

/**
 * Nebulae stand where they would in a galaxy and say something about the vault: gas glows
 * around folders with recent work, dust gathers around empty ones, and shells of old
 * stars mark folders nobody has touched for a long time.
 */
export function planNebulae(galaxy: GalaxyNode, density: number, now: number, limit = 14): NebulaPlan[] {
	const { type } = galaxy.traits;
	if (type === 'elliptical') return [];
	const plans: NebulaPlan[] = [];
	const systems = galaxy.children.filter((child): child is SystemNode => child.kind === 'system');
	const chance = clamp((0.30 + 2.2 / (systems.length + 4)) * density, 0, 0.95) * (type === 'lenticular' ? 0.4 : 1);
	for (const system of systems) {
		if (plans.length >= limit) break;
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
		const kind = rng.weighted(NEBULA_KINDS.map((name) => [name, weights[name]] as const));
		const small = kind === 'planetary' ? 0.42 : kind === 'remnant' ? 0.65 : 1;
		const [x, y, z] = system.traits.position;
		const radius = rng.range(0.055, 0.105) * small;
		plans.push({
			id: system.id,
			kind,
			// Slightly beside the star, so the system itself stays visible.
			position: [x + rng.range(-0.5, 0.5) * radius, y + rng.range(-0.3, 0.3) * radius, z + rng.range(-0.5, 0.5) * radius],
			radius,
			seed: hashString(system.id) % 9973,
		});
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
		this.mesh.rotation.set(rng.range(0, 6), rng.range(0, 6), rng.range(0, 6));
		const flat = plan.kind === 'emission' || plan.kind === 'reflection' || plan.kind === 'dark';
		this.mesh.scale.set(radius * (flat ? rng.range(1, 1.35) : 1), radius * (flat ? rng.range(0.7, 1) : 1), radius);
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
		this.mesh.visible = settings.nebulaVisibility > 0 && pixels > 1.5;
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
			uSaturation: settings.nebulaColor * 1.1,
			uFade: this.presence,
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
