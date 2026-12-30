import {
	BackSide,
	BoxGeometry,
	CubeCamera,
	CubeTexture,
	DataTexture,
	HalfFloatType,
	LinearFilter,
	LinearMipmapLinearFilter,
	Mesh,
	NoBlending,
	OrthographicCamera,
	PlaneGeometry,
	RGBAFormat,
	RepeatWrapping,
	Scene,
	ShaderMaterial,
	Texture,
	UnsignedByteType,
	Vector3,
	Vector4,
	WebGL3DRenderTarget,
	WebGLArrayRenderTarget,
	WebGLCubeRenderTarget,
	WebGLRenderTarget,
	type IUniform,
	type WebGLRenderer,
} from 'three';
import { equatorialDirection, type BodyId } from '../data/solarSystem';
import type { Archetype, GalaxyTraits } from '../types';
import { Random, clamp } from '../utils/MathUtils';
import { GALAXY_MAP_FRAGMENT } from './shaders/galaxy';
import { NOISE } from './shaders/noise';
import { PLANET_BAKE_FRAGMENT } from './shaders/planetSurface';
import { GROUNDS, REAL_LOOKS } from './RealLooks';
import { decodeMap, type MapName } from './RealMaps';
import { REAL_BAKE_FRAGMENT } from './shaders/realSurface';
import { SKY_BAKE_FRAGMENT } from './shaders/sky';

export const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/** Draws a shader over a whole render target. */
export class FullscreenPass {
	private readonly scene = new Scene();
	private readonly camera = new OrthographicCamera();
	private readonly mesh = new Mesh(new PlaneGeometry(2, 2));

	constructor() {
		this.mesh.frustumCulled = false;
		this.scene.add(this.mesh);
	}

	render(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null, layer = 0): void {
		this.mesh.material = material;
		renderer.setRenderTarget(target, layer);
		renderer.render(this.scene, this.camera);
	}

	/** Compiles a shader in the background, so its first use does not stall. */
	compile(renderer: WebGLRenderer, material: ShaderMaterial): Promise<unknown> {
		this.mesh.material = material;
		return renderer.compileAsync(this.scene, this.camera);
	}

	dispose(): void {
		this.mesh.geometry.dispose();
	}
}

export const quadMaterial = (fragmentShader: string, uniforms: Record<string, IUniform>): ShaderMaterial =>
	new ShaderMaterial({ vertexShader: QUAD_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending });

const valueless = (...names: string[]): Record<string, IUniform> => Object.fromEntries(names.map((name) => [name, { value: null }]));

/** Writes several uniforms at once. */
export function set(material: ShaderMaterial, values: Record<string, unknown>): void {
	for (const [name, value] of Object.entries(values)) {
		const uniform = material.uniforms[name];
		if (uniform) uniform.value = value;
	}
}

export interface PlanetMaps {
	color: WebGLRenderTarget;
	/** Object-space normal, with clouds or lava in the fourth channel. */
	normal: WebGLRenderTarget;
}

export function disposeMaps(maps: PlanetMaps | null): void {
	maps?.color.dispose();
	maps?.normal.dispose();
}

export interface MoonMaps {
	color: WebGLArrayRenderTarget;
	normal: WebGLArrayRenderTarget;
	layers: number;
}

const NOISE_BAKE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float uZ;
${NOISE}
vec3 wrapHash(vec3 i, float period) { return hash33(mod(i, period) + period); }
float tileNoise(vec3 p, float period) {
	p *= period;
	vec3 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	#define G(o) dot(wrapHash(i + o, period) * 2.0 - 1.0, f - o)
	float n = mix(
		mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
		mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
	return n * 1.25;
}
float cells(vec3 p, float period) {
	p *= period;
	vec3 i = floor(p), f = p - i; float d = 9.0;
	NEIGHBOURS {
		vec3 o = NEIGHBOUR, r = o + wrapHash(i + o, period) - f;
		d = min(d, dot(r, r));
	}
	return sqrt(d);
}
void main() {
	vec3 p = vec3(vUv, uZ);
	float soft = 0.0, amp = 0.5, per = 4.0, rid = 0.0, fine = 0.0;
	for (int i = 0; i < 4 + uZero; i++) {
		float n = tileNoise(p, per);
		soft += amp * n;
		float r = 1.0 - abs(tileNoise(p + 0.37, per)); rid += amp * r * r;
		fine += amp * tileNoise(p + 0.61, per * 3.0);
		amp *= 0.5; per *= 2.0;
	}
	gl_FragColor = vec4(saturate(soft * 0.9 + 0.5), saturate(rid), saturate(fine * 0.9 + 0.5), saturate(cells(p, 6.0) * 0.65 + cells(p, 13.0) * 0.35));
}`;

const seedVector = (seed: number): Vector3 => {
	const rng = new Random(seed);
	return new Vector3(rng.range(-50, 50), rng.range(-50, 50), rng.range(-50, 50));
};

/** Pole of the galactic band in the sky of a system, and the direction of the galaxy's centre. */
export function skyFrame(seed: number): { axis: Vector3; core: Vector3 } {
	const rng = new Random(seed);
	const axis = new Vector3(rng.range(-0.5, 0.5), 1, rng.range(-0.6, 0.6)).normalize();
	const core = new Vector3(rng.range(-1, 1), 0, rng.range(-1, 1)).cross(axis).normalize();
	return { axis, core };
}

interface Job {
	run: () => void;
	priority: number;
}

/**
 * Paints textures on the GPU. Shaders compile in the background and work is handed out
 * a little per frame, so a new system never freezes the interface.
 */
export class TextureGenerator {
	private readonly pass = new FullscreenPass();
	private readonly planetMaterials = new Map<Archetype, Promise<ShaderMaterial>>();
	private readonly jobs: Job[] = [];
	private noise: WebGL3DRenderTarget | null = null;
	private moons: { size: number; maps: MoonMaps } | null = null;
	private disposed = false;
	private readonly helpers = {
		noise: quadMaterial(NOISE_BAKE_FRAGMENT, { uZ: { value: 0 } }),
		copy: quadMaterial(`varying vec2 vUv; uniform sampler2D uMap; void main() { gl_FragColor = texture2D(uMap, vUv); }`, { uMap: { value: null } }),
		galaxy: quadMaterial(GALAXY_MAP_FRAGMENT, valueless('uSeed', 'uType', 'uArms', 'uPitch', 'uBulge', 'uDust', 'uWarmth', 'uBar', 'uContrast', 'uPatch', 'uBirth', 'uRing', 'uRingWidth', 'uLopsided', 'uCompanion')),
		sky: new ShaderMaterial({
			side: BackSide,
			depthTest: false,
			depthWrite: false,
			blending: NoBlending,
			vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
			fragmentShader: SKY_BAKE_FRAGMENT,
			uniforms: valueless('uSeed', 'uAxis', 'uCore', 'uBand', 'uDust', 'uGas'),
		}),
	};
	/** Largest edge a generated texture may have. */
	maxSize = 2048;

	constructor(private readonly renderer: WebGLRenderer) {}

	/** Compiles the helper shaders without blocking and returns the 3D noise every volume needs. */
	async prepare(): Promise<Texture> {
		await Promise.all(Object.values(this.helpers).map((material) => this.pass.compile(this.renderer, material)));
		return this.noise3D();
	}

	get pending(): number {
		return this.jobs.length;
	}

	/**
	 * Runs queued work. The GPU does it later, so its cost only shows in the length of the
	 * next frame: `interval` milliseconds. More is done while frames stay short.
	 */
	work(interval: number): void {
		if (this.jobs.length === 0) {
			// Decoded source maps are large. Once nothing needs them for a while they are let go.
			if (this.decoded.size > 0 && ++this.quiet > 900) this.releaseMaps();
			return;
		}
		this.quiet = 0;
		this.batch = clamp(interval > 30 ? this.batch * 0.5 : interval < 20 ? this.batch + 0.25 : this.batch, 1, 8);
		this.jobs.sort((a, b) => a.priority - b.priority);
		for (let i = 0; i < Math.floor(this.batch); i++) this.jobs.shift()?.run();
		this.renderer.setRenderTarget(null);
	}
	private batch = 1;

	private enqueue(priority: number, run: () => void): void {
		this.jobs.push({ run, priority });
	}

	private planetMaterial(kind: Archetype): Promise<ShaderMaterial> {
		let ready = this.planetMaterials.get(kind);
		if (!ready) {
			// One output per pass: with two, Direct3D compiles the shader a second time on first use.
			const material = quadMaterial(PLANET_BAKE_FRAGMENT(kind), { uSeed: { value: new Vector3() }, uTune: { value: new Vector4() }, uOctaves: { value: 8 }, uPass: { value: 0 } });
			ready = this.pass.compile(this.renderer, material).then(() => material);
			this.planetMaterials.set(kind, ready);
		}
		return ready;
	}

	private planetTarget(height: number): WebGLRenderTarget {
		const target = new WebGLRenderTarget(height * 2, height, {
			type: UnsignedByteType,
			format: RGBAFormat,
			minFilter: LinearMipmapLinearFilter,
			magFilter: LinearFilter,
			generateMipmaps: true,
			depthBuffer: false,
			anisotropy: 8,
		});
		target.texture.wrapS = RepeatWrapping;
		return target;
	}

	/** Paints the surface of a planet. Large maps are painted in strips over several frames. */
	planet(kind: Archetype, seed: number, width: number, priority: number, done: (maps: PlanetMaps) => void): () => void {
		let cancelled = false;
		const height = Math.min(width, this.maxSize) / 2;
		void this.planetMaterial(kind).then((material) => {
			if (cancelled || this.disposed) return;
			const rng = new Random(seed + 77);
			this.paint(material, height, priority, () => cancelled, done, {
				uSeed: seedVector(seed),
				uTune: new Vector4(rng.next(), rng.next(), rng.next(), rng.next()),
			});
		});
		return () => (cancelled = true);
	}

	/** Fills colour and normal map in strips over several frames. */
	private paint(
		material: ShaderMaterial,
		height: number,
		priority: number,
		isCancelled: () => boolean,
		done: (maps: PlanetMaps) => void,
		looks: Record<string, unknown>,
	): void {
			const maps: PlanetMaps = { color: this.planetTarget(height), normal: this.planetTarget(height) };
			const strips = Math.max(1, Math.round((height * height) / (256 * 512)));
			const values = {
				...looks,
				uOctaves: height >= 1024 ? 10 : height >= 512 ? 9 : 8,
			};
			for (let i = 0; i < strips; i++) {
				this.enqueue(priority, () => {
					if (isCancelled() || this.disposed) {
						disposeMaps(maps);
						return;
					}
					const from = Math.floor((height * i) / strips);
					[maps.color, maps.normal].forEach((target, pass) => {
						set(material, { ...values, uPass: pass });
						target.scissorTest = strips > 1;
						target.scissor.set(0, from, height * 2, Math.ceil(height / strips) + 1);
						// Smaller versions of the texture are only useful once every strip is there.
						target.texture.generateMipmaps = i === strips - 1;
						this.pass.render(this.renderer, material, target);
					});
					if (i === strips - 1) done(maps);
				});
			}
	}

	/** Paints a real world from its spacecraft map, adding detail finer than the map. */
	realPlanet(id: BodyId, seed: number, width: number, priority: number, done: (maps: PlanetMaps) => void): () => void {
		let cancelled = false;
		const look = REAL_LOOKS[id];
		const height = Math.min(width, this.maxSize) / 2;
		void Promise.all([this.realMaterial(), look.map && this.map(look.map), look.relief && this.map(look.relief)]).then(([material, map, relief]) => {
			if (cancelled || this.disposed) return;
			const image = map ? (map.image as { width: number }) : null;
			const rng = new Random(seed + 77);
			this.paint(material, height, priority, () => cancelled, done, {
				uMap: map || BLACK,
				uRelief: relief || BLACK,
				uHasRelief: relief ? 1 : 0,
				uMapSize: image?.width ?? 1024,
				uGround: GROUNDS.indexOf(look.ground),
				uGrain: look.grain,
				uBump: look.bump,
				uTintA: new Vector3(...(look.tints?.[0] ?? [0, 0, 0])),
				uTintB: new Vector3(...(look.tints?.[1] ?? [0, 0, 0])),
				uSeed: seedVector(seed),
				uTune: new Vector4(rng.next(), rng.next(), rng.next(), rng.next()),
			});
		});
		return () => (cancelled = true);
	}

	private realReady: Promise<ShaderMaterial> | null = null;
	private realMaterial(): Promise<ShaderMaterial> {
		if (!this.realReady) {
			const names = ['uMap', 'uRelief', 'uHasRelief', 'uMapSize', 'uGround', 'uGrain', 'uBump', 'uTintA', 'uTintB', 'uSeed', 'uTune', 'uOctaves', 'uPass'];
			const material = quadMaterial(REAL_BAKE_FRAGMENT, valueless(...names));
			this.realReady = this.pass.compile(this.renderer, material).then(() => material);
		}
		return this.realReady;
	}

	private quiet = 0;
	private releaseMaps(): void {
		for (const [name, texture] of this.decoded) {
			// City lights are read every frame.
			if (name === 'night') continue;
			void texture.then((t) => t.dispose());
			this.decoded.delete(name);
		}
	}

	private readonly decoded = new Map<MapName, Promise<Texture>>();
	private map(name: MapName): Promise<Texture> {
		let texture = this.decoded.get(name);
		if (!texture) this.decoded.set(name, (texture = decodeMap(name)));
		return texture;
	}

	/** Compiles the shader for real worlds, so they do not appear one by one. */
	async prepareReal(): Promise<void> {
		await this.realMaterial();
	}

	/** Lights of Earth's cities at night. */
	lights(): Promise<Texture> {
		return this.map('night');
	}

	/** Surfaces shared by all moons; combined with rotation and tint they rarely repeat visibly. */
	async moonMaps(width: number): Promise<MoonMaps> {
		const size = Math.min(width, this.maxSize);
		if (this.moons?.size === size) return this.moons.maps;
		// Notes borrow the faces of real moons.
		const kinds: BodyId[] = ['moon', 'rhea', 'ganymede', 'callisto', 'europa', 'dione', 'triton', 'mimas', 'umbriel', 'tethys', 'titania', 'mercury'];
		const options = {
			type: UnsignedByteType,
			format: RGBAFormat,
			minFilter: LinearMipmapLinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			generateMipmaps: true,
			wrapS: RepeatWrapping,
			anisotropy: 4,
		} as const;
		const color = new WebGLArrayRenderTarget(size, size / 2, kinds.length, options);
		const normal = new WebGLArrayRenderTarget(size, size / 2, kinds.length, options);
		const { copy } = this.helpers;
		await Promise.all(
			kinds.map(
				(kind, layer) =>
					new Promise<void>((resolve) => {
						this.realPlanet(kind, 9000 + layer * 13, size, 1, (maps) => {
							for (const [target, map] of [[color, maps.color], [normal, maps.normal]] as const) {
								set(copy, { uMap: map.texture });
								target.texture.generateMipmaps = layer === kinds.length - 1;
								this.pass.render(this.renderer, copy, target, layer);
							}
							disposeMaps(maps);
							resolve();
						});
					}),
			),
		);
		this.disposeMoons();
		const maps = { color, normal, layers: kinds.length };
		this.moons = { size, maps };
		return maps;
	}

	private disposeMoons(): void {
		this.moons?.maps.color.dispose();
		this.moons?.maps.normal.dispose();
		this.moons = null;
	}

	/**
	 * Tileable 3D noise for ray marching: soft, ridged, fine and cellular noise in one texture.
	 * Reading it is many times cheaper than computing noise at every step.
	 */
	private noise3D(): Texture {
		if (this.noise) return this.noise.texture;
		const size = 96;
		const target = new WebGL3DRenderTarget(size, size, size, {
			type: UnsignedByteType,
			format: RGBAFormat,
			minFilter: LinearFilter,
			magFilter: LinearFilter,
			depthBuffer: false,
			wrapS: RepeatWrapping,
			wrapT: RepeatWrapping,
		});
		target.texture.wrapR = RepeatWrapping;
		const material = this.helpers.noise;
		for (let z = 0; z < size; z++) {
			(material.uniforms.uZ as IUniform<number>).value = (z + 0.5) / size;
			this.pass.render(this.renderer, material, target, z);
		}
		this.renderer.setRenderTarget(null);
		this.noise = target;
		return target.texture;
	}

	/** The far background of a scene. */
	sky(seed: number, look: { band: number; dust: number; gas: number; real?: boolean }): WebGLCubeRenderTarget {
		const target = new WebGLCubeRenderTarget(Math.min(1024, this.maxSize), { type: HalfFloatType, generateMipmaps: false, minFilter: LinearFilter, depthBuffer: false });
		const { axis, core } = skyFrame(seed);
		if (look.real) {
			axis.set(...equatorialDirection(192.859, 27.128));
			core.set(...equatorialDirection(266.405, -28.936));
		}
		const material = this.helpers.sky;
		set(material, { uSeed: seedVector(seed), uAxis: axis, uCore: core, uBand: look.band, uDust: look.dust, uGas: look.gas });
		const scene = new Scene();
		const box = new Mesh(new BoxGeometry(10, 10, 10), material);
		scene.add(box);
		new CubeCamera(0.1, 100, target).update(this.renderer, scene);
		this.renderer.setRenderTarget(null);
		box.geometry.dispose();
		return target;
	}

	/** Face-on map of a galaxy: starlight in rgb, dust in alpha. The disc is later given thickness by ray marching. */
	galaxyMap(traits: GalaxyTraits, seed: number, width: number, target?: WebGLRenderTarget, layer = 0): WebGLRenderTarget {
		const size = Math.min(width, this.maxSize * 2);
		const output =
			target ??
			new WebGLRenderTarget(size, size, { type: UnsignedByteType, anisotropy: 8, format: RGBAFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, depthBuffer: false });
		const material = this.helpers.galaxy;
		set(material, {
			uSeed: seedVector(seed),
			uType: ['spiral', 'barred', 'elliptical', 'lenticular', 'irregular'].indexOf(traits.type),
			uArms: traits.arms,
			uPitch: traits.pitch,
			uBulge: traits.bulge,
			uDust: traits.dust,
			uWarmth: traits.warmth,
			uBar: traits.bar,
			uContrast: traits.contrast,
			uPatch: traits.patchiness,
			uBirth: traits.starBirth,
			uRing: traits.ring,
			uRingWidth: traits.ringWidth,
			uLopsided: traits.lopsided,
			uCompanion: traits.companion,
		});
		this.pass.render(this.renderer, material, output, layer);
		this.renderer.setRenderTarget(null);
		return output;
	}

	/** Forgets cached textures. They are painted again on demand. */
	clear(): void {
		this.disposeMoons();
		this.releaseMaps();
	}

	dispose(): void {
		this.disposed = true;
		this.jobs.length = 0;
		this.clear();
		this.noise?.dispose();
		void this.realReady?.then((material) => material.dispose());
		for (const material of Object.values(this.helpers)) material.dispose();
		for (const material of this.planetMaterials.values()) void material.then((m) => m.dispose());
		this.pass.dispose();
	}
}

/** A black stand-in for textures that are still being painted. */
export const BLACK = new DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
BLACK.needsUpdate = true;
export const BLACK_CUBE = new CubeTexture();
