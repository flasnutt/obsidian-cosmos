import { BufferAttribute, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Quaternion, ShaderMaterial, Vector3, type IUniform } from 'three';
import { Random, TAU, clamp } from '../utils/MathUtils';
import { PREMULTIPLIED } from './PlanetRenderer';
import type { Frame } from './Renderer';
import type { Ejection } from './StellarActivity';
import { set } from './TextureGenerator';
import { EJECTION_FRAGMENT, EJECTION_VERTEX } from './shaders/ejection';

const SEGMENTS = 72;
const LINES = 420;
const SHARE = { low: 0.4, medium: 0.7, high: 1 };

/** Height of the front above the centre of the star, in stellar radii: slow at first, then coasting. */
export const frontHeight = ({ age, speed }: Pick<Ejection, 'age' | 'speed'>): number => 1.03 + speed * age * (0.25 + 0.75 * Math.min(1, age / 12));

/** One coronal mass ejection, drawn as the field lines of an expanding magnetic rope. */
export class EjectionBody {
	readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
	private current = 0;
	/** Once thrown out, the cloud no longer turns with the star. */
	private readonly launch = new Quaternion();

	constructor(shared: Record<string, IUniform>) {
		this.mesh = new Mesh(
			ropeGeometry(),
			new ShaderMaterial({
				vertexShader: EJECTION_VERTEX,
				fragmentShader: EJECTION_FRAGMENT,
				side: DoubleSide,
				uniforms: {
					...shared,
					uSeed: { value: 0 },
					uDir: { value: new Vector3() },
					uSide: { value: new Vector3() },
					uHeight: { value: 1 },
					uSpread: { value: 0.4 },
					uPixel: { value: 0.001 },
					uAge: { value: 0 },
					uLight: { value: 0 },
					uFray: { value: 0 },
				},
				...PREMULTIPLIED,
			}),
		);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 6;
		this.mesh.visible = false;
	}

	update(ejection: Ejection | undefined, rotation: Quaternion, frame: Frame, fade: number): void {
		this.mesh.visible = ejection !== undefined;
		if (!ejection) {
			this.current = 0;
			return;
		}
		if (this.current !== ejection.id) {
			this.current = ejection.id;
			this.launch.copy(rotation);
		}
		const direction = new Vector3(...ejection.direction).applyQuaternion(this.launch);
		const turn = ejection.seed * 0.7;
		const east = new Vector3(0, 1, 0).cross(direction);
		if (east.lengthSq() < 1e-3) east.set(1, 0, 0);
		east.normalize().applyAxisAngle(direction, turn);
		const height = frontHeight(ejection);
		const t = ejection.age / ejection.life;
		set(this.mesh.material, {
			uDir: direction,
			uSide: east,
			uHeight: height,
			uSpread: ejection.width,
			uSeed: ejection.seed,
			uAge: ejection.age,
			// The same matter spreads over an ever larger surface.
			uLight: ejection.brightness * Math.min(1, ejection.age / 3) * (1 - t) ** 1.3 * (1.15 / height ** 1.25),
			uFray: 0.12 + 0.42 * t,
			uPixel: (2 * Math.tan((frame.camera.fov * Math.PI) / 360)) / frame.pixelHeight,
			uFade: fade,
		});
		this.mesh.geometry.instanceCount = Math.round(LINES * SHARE[frame.settings.volumetricQuality]);
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
	}
}

/** Ribbons in random order, so drawing fewer of them thins the whole cloud evenly. */
function ropeGeometry(): InstancedBufferGeometry {
	const rng = new Random(4711);
	const strip = new Float32Array((SEGMENTS + 1) * 4);
	const index: number[] = [];
	for (let i = 0; i <= SEGMENTS; i++) {
		strip.set([i / SEGMENTS, -1, i / SEGMENTS, 1], i * 4);
		if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
	}
	const line = new Float32Array(LINES * 4);
	const look = new Float32Array(LINES * 3);
	for (let i = 0; i < LINES; i++) {
		const kind = rng.weighted([[0, 34], [1, 50], [2, 16]] as const);
		// Most matter sits in a thin shell around an almost empty cavity.
		const distance = kind === 2 ? 0.30 * Math.sqrt(rng.next()) : clamp(1 + rng.gaussian() * 0.10, 0.6, 1.25);
		line.set([rng.next() * TAU, distance, kind === 2 ? rng.range(0.1, 0.35) : rng.range(0.45, 0.8), rng.next()], i * 4);
		if (kind === 0) look.set([rng.range(0.02, 0.05), rng.range(0.10, 0.22), kind], i * 3);
		else if (kind === 1) look.set([rng.range(0.05, 0.22), rng.range(0.004, 0.018), kind], i * 3);
		else look.set([rng.range(0.10, 0.34), rng.range(0.006, 0.026), kind], i * 3);
	}
	const geometry = new InstancedBufferGeometry();
	geometry.setIndex(index);
	geometry.setAttribute('aStrip', new BufferAttribute(strip, 2));
	geometry.setAttribute('aLine', new InstancedBufferAttribute(line, 4));
	geometry.setAttribute('aLook', new InstancedBufferAttribute(look, 3));
	return geometry;
}
