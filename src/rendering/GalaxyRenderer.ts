import {
	AdditiveBlending,
	BackSide,
	BufferAttribute,
	BufferGeometry,
	DynamicDrawUsage,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	LinearFilter,
	LinearMipmapLinearFilter,
	Matrix4,
	Mesh,
	Points,
	Quaternion,
	RGBAFormat,
	ShaderMaterial,
	SphereGeometry,
	UnsignedByteType,
	Vector3,
	WebGLArrayRenderTarget,
	type Texture,
	type WebGLRenderTarget,
} from 'three';
import type { GalaxyNode, GalaxyTraits } from '../types';
import { Random, TAU, armAngle, blackbody, clamp, smoothstep } from '../utils/MathUtils';
import { set } from './TextureGenerator';
import { PREMULTIPLIED, pixelRadius } from './PlanetRenderer';
import type { Frame } from './Renderer';
import { NEBULA_VERTEX } from './shaders/nebula';
import { GALAXY_VOLUME_FRAGMENT, galaxyMarch } from './shaders/galaxy';
import { NOISE } from './shaders/noise';
import type { TextureGenerator } from './TextureGenerator';

const roundness = (traits: GalaxyTraits): number => (traits.type === 'elliptical' ? 1 : 0);

/** The galaxy the camera is inside of, with its own large map and individually drawn stars. */
export class GalaxyBody {
	readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;
	readonly stars: Points<BufferGeometry, ShaderMaterial>;
	private map: WebGLRenderTarget;
	private readonly inverse = new Matrix4();
	private static readonly STARS = 110000;

	constructor(node: GalaxyNode, textures: TextureGenerator, noise: Texture, readonly radius: number) {
		this.map = textures.galaxyMap(node.traits, node.seed, 4096);
		this.mesh = new Mesh(
			new SphereGeometry(1.12, 48, 32),
			new ShaderMaterial({
				vertexShader: NEBULA_VERTEX,
				fragmentShader: GALAXY_VOLUME_FRAGMENT,
				side: BackSide,
				depthTest: false,
				uniforms: {
					uInverse: { value: this.inverse },
					uMap: { value: this.map.texture },
					uRound: { value: roundness(node.traits) },
					uBulge: { value: node.traits.bulge },
					uJet: { value: node.traits.jet },
					uNoise: { value: noise },
					uClose: { value: 0 },
					uGain: { value: 1 },
					uDustAmount: { value: 1 },
					uFade: { value: 1 },
					uSteps: { value: 48 },
					uLod: { value: 0 },
				},
				...PREMULTIPLIED,
			}),
		);
		this.mesh.scale.setScalar(radius);
		this.stars = this.scatter(node.traits, node.seed);
	}

	/** Unresolved background stars that give the galaxy its grain. They do not stand for notes. */
	private scatter(traits: GalaxyTraits, seed: number): Points<BufferGeometry, ShaderMaterial> {
		const rng = new Random(seed + 11);
		const count = GalaxyBody.STARS;
		const place = new Float32Array(count * 3);
		const color = new Float32Array(count * 3);
		for (let i = 0; i < count; i++) {
			let x: number, y: number, z: number;
			let young = false;
			const { type, arms, pitch, bar, ring, ringWidth, starBirth, lopsided } = traits;
			const inBulge = rng.next() < (type === 'elliptical' ? 1 : clamp(0.05 + traits.bulge * 0.22, 0, 0.6));
			if (inBulge) {
				const d = rng.direction();
				const r = (type === 'elliptical' ? 0.26 : 0.035 + traits.bulge * 0.075) * -Math.log(1 - rng.next() * 0.985);
				[x, y, z] = [d[0] * r, d[1] * r * 0.65, d[2] * r];
			} else if (type === 'irregular') {
				[x, y, z] = [rng.gaussian() * 0.33, rng.gaussian() * 0.035, rng.gaussian() * 0.28];
				young = rng.next() < 0.4;
			} else {
				const inRing = ring > 0 && rng.next() < 0.45;
				const r = inRing ? ring + rng.gaussian() * ringWidth * 0.7 : clamp(-0.28 * Math.log(1 - rng.next() * 0.96), 0.04, 1);
				const onArm = !inRing && type !== 'lenticular' && r > bar && rng.next() < 0.3 + 0.5 * traits.contrast;
				const a = onArm ? armAngle(r, pitch) + (Math.floor(rng.next() * arms) * TAU) / arms + rng.gaussian() * (0.12 + 0.16 * traits.patchiness) : rng.next() * TAU;
				[x, y, z] = [Math.cos(a) * r, rng.gaussian() * 0.008 * (1 + r), Math.sin(a) * r];
				young = (onArm || inRing) && rng.next() < 0.2 + 0.4 * starBirth;
				// The map is skewed the same way.
				const skew = 1 - lopsided * 0.08 * (x * 0.86 - z * 0.5);
				x *= skew;
				z *= skew;
			}
			place.set([x * this.radius, y * this.radius, z * this.radius], i * 3);
			const light = Math.min(0.10 * (1 - rng.next()) ** -0.62, 3);
			const [r, g, b] = blackbody(young ? rng.range(8000, 20000) : rng.range(3300, 6200));
			color.set([r * light, g * light, b * light], i * 3);
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(place, 3));
		geometry.setAttribute('aColor', new BufferAttribute(color, 3));
		const points = new Points(
			geometry,
			new ShaderMaterial({
				blending: AdditiveBlending,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				uniforms: { uScale: { value: 1 }, uGain: { value: 1 } },
				vertexShader: /* glsl */ `attribute vec3 aColor; varying vec3 vColor; uniform float uScale, uGain;
void main() {
	vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v;
	float near = 26.0 / max(-v.z, 1.0);
	gl_PointSize = clamp(1.7 + near * 0.5, 1.7, 3.6) * uScale; vColor = aColor * uGain * clamp(near * near * 2.2, 0.55, 3.0);
}`,
				fragmentShader: /* glsl */ `varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 > 1.0) discard; gl_FragColor = vec4(vColor * exp(-r2 * 3.0), 1.0); }`,
			}),
		);
		points.frustumCulled = false;
		return points;
	}

	update(frame: Frame, focus: Vector3): void {
		const { settings } = frame;
		// Up close the glow of a galaxy resolves into single stars with dark space between them.
		const inside = 1 - smoothstep(0.05, 0.9, frame.camera.position.distanceTo(focus) / this.radius);
		this.mesh.updateMatrixWorld();
		this.inverse.copy(this.mesh.matrixWorld).invert();
		this.mesh.visible = settings.galaxyVisibility > 0;
		const distance = frame.camera.position.length();
		const pixels = pixelRadius(this.radius, distance, frame);
		set(this.mesh.material, {
			uSteps: settings.disableExpensive ? 20 : Math.max(28, Math.round(frame.marchSteps * 1.2)),
			uGain: 0.95 * settings.galaxyVisibility * (1 - 0.90 * inside),
			// Fine structure fades in as the camera comes down to the disc.
			uClose: settings.disableExpensive ? 0 : clamp((pixels / frame.pixelHeight - 0.9) * 0.5, 0, 1),
			uDustAmount: settings.darkDust,
			uLod: clamp(Math.log2(this.map.width / 2.2 / Math.max(pixels, 1)) - 1, 0, 7),
		});
		this.stars.geometry.setDrawRange(0, Math.round((GalaxyBody.STARS / 2) * settings.galaxyStarDensity));
		set(this.stars.material, { uScale: Math.max(0.8, frame.pixelHeight / 1000), uGain: settings.galaxyVisibility * (1 + 1.6 * inside) });
	}

	dispose(): void {
		this.map.dispose();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.stars.geometry.dispose();
		this.stars.material.dispose();
	}
}

const FIELD_VERTEX = /* glsl */ `
attribute vec4 aPlace, aTurn, aLook, aExtra; attribute float aBulge; varying float vBulge;
varying vec3 vLocal, vEye; varying vec4 vLook; varying vec3 vTint; flat varying int vSteps; varying float vLod;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
	vLook = aLook; vTint = aExtra.rgb; vSteps = int(aExtra.a);
	vBulge = aBulge;
	vLocal = position;
	vEye = turn(vec4(-aTurn.xyz, aTurn.w), (cameraPosition - aPlace.xyz) / aPlace.w);
	vLod = clamp(log2(1024.0 / 2.2 / max(aLook.w, 1.0)), 0.0, 6.0);
	gl_Position = projectionMatrix * viewMatrix * vec4(aPlace.xyz + turn(aTurn, position) * aPlace.w, 1.0);
}`;
const FIELD_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uMaps; uniform float uGain, uDustAmount, uFade;
varying float vBulge; varying vec3 vLocal, vEye; varying vec4 vLook; varying vec3 vTint; flat varying int vSteps; varying float vLod;
${NOISE}
${galaxyMarch('textureLod(uMaps, vec3(p.xz / 2.2 + 0.5, vLook.x), vLod)')}
void main() {
	vec4 g = marchGalaxy(vEye, normalize(vLocal - vEye), vLook.y, vBulge, vSteps, dither(gl_FragCoord.xy), uDustAmount);
	if (g.a < 0.0005 && luma(g.rgb) < 0.0004) discard;
	gl_FragColor = vec4(g.rgb * vTint * uGain, g.a) * vLook.z * uFade;
}`;

const MAP_LAYERS = 20;
const SIZE = 1024;

interface FieldGalaxy {
	node: GalaxyNode;
	layer: number;
	presence: number;
	leaving: boolean;
	position: Vector3;
}

/** Many galaxies seen from outside. The first twenty have maps of their own; further ones share them. */
export class GalaxyField {
	readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
	readonly galaxies = new Map<string, FieldGalaxy>();
	private readonly maps: WebGLArrayRenderTarget;
	private painted = 0;
	private capacity = 0;
	private attributes: InstancedBufferAttribute[] = [];

	constructor(
		private readonly textures: TextureGenerator,
		private readonly unit: number,
	) {
		this.maps = new WebGLArrayRenderTarget(SIZE, SIZE, MAP_LAYERS, {
			type: UnsignedByteType,
			format: RGBAFormat,
			minFilter: LinearMipmapLinearFilter,
			magFilter: LinearFilter,
			generateMipmaps: true,
			depthBuffer: false,
		});
		this.mesh = new Mesh(
			new InstancedBufferGeometry(),
			new ShaderMaterial({
				vertexShader: FIELD_VERTEX,
				fragmentShader: FIELD_FRAGMENT,
				side: BackSide,
				depthTest: false,
				uniforms: { uMaps: { value: this.maps.texture }, uGain: { value: 1 }, uDustAmount: { value: 1 }, uFade: { value: 1 } },
				...PREMULTIPLIED,
			}),
		);
		this.mesh.frustumCulled = false;
		this.reserve(16);
	}

	sync(nodes: GalaxyNode[], instant: boolean): void {
		const ids = new Set(nodes.map((node) => node.id));
		for (const galaxy of this.galaxies.values()) if (!ids.has(galaxy.node.id)) galaxy.leaving = true;
		for (const node of nodes) {
			const known = this.galaxies.get(node.id);
			if (known) {
				// A galaxy that changes its nature is painted anew.
				if (known.node.traits.model !== node.traits.model || known.node.traits.type !== node.traits.type) this.paint(node, known.layer);
				known.node = node;
				known.leaving = false;
				continue;
			}
			this.galaxies.set(node.id, { node, layer: this.layerFor(node), presence: instant ? 1 : 0, leaving: false, position: new Vector3(...node.traits.position).multiplyScalar(this.unit) });
		}
		this.reserve(this.galaxies.size);
	}

	private paint(node: GalaxyNode, layer: number): void {
		this.textures.galaxyMap(node.traits, node.seed, SIZE, this.maps, layer);
	}

	private layerFor(node: GalaxyNode): number {
		if (this.painted < MAP_LAYERS) {
			this.paint(node, this.painted);
			return this.painted++;
		}
		const same = [...this.galaxies.values()].filter((galaxy) => galaxy.node.traits.type === node.traits.type);
		return same.length > 0 ? (same[node.seed % same.length] as FieldGalaxy).layer : node.seed % MAP_LAYERS;
	}

	update(frame: Frame): void {
		const { settings, camera, clocks } = frame;
		const [place, turn, look, extra] = this.attributes as [InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute];
		const goal = new Vector3();
		const axis = new Vector3();
		const up = new Vector3(0, 1, 0);
		const turned = new Quaternion();
		const spin = new Quaternion();
		// Far first, so that nearer galaxies cover the ones behind.
		const ordered = [...this.galaxies.values()].sort((a, b) => b.position.distanceToSquared(camera.position) - a.position.distanceToSquared(camera.position));
		let count = 0;
		for (const galaxy of ordered) {
			galaxy.presence = clamp(galaxy.presence + (galaxy.leaving ? -1 : 1) * frame.dt * 0.8, 0, 1);
			if (galaxy.leaving && galaxy.presence === 0) {
				this.galaxies.delete(galaxy.node.id);
				continue;
			}
			const { traits } = galaxy.node;
			galaxy.position.lerp(goal.set(...traits.position).multiplyScalar(this.unit), Math.min(1, frame.dt * 1.5));
			const radius = traits.radius * this.unit;
			const pixels = pixelRadius(radius, galaxy.position.distanceTo(camera.position), frame);
			turned.setFromUnitVectors(up, axis.set(...traits.axis)).multiply(spin.setFromAxisAngle(up, -clocks.galaxy * 0.0035 + galaxy.node.seed));
			place.setXYZW(count, galaxy.position.x, galaxy.position.y, galaxy.position.z, radius);
			turn.setXYZW(count, turned.x, turned.y, turned.z, turned.w);
			look.setXYZW(count, galaxy.layer, roundness(traits), galaxy.presence, pixels);
			const [r, g, b] = blackbody(6900 - traits.warmth * 1500);
			const steps = settings.disableExpensive ? 10 : clamp(Math.round((pixels / 160) * frame.marchSteps), 10, frame.marchSteps);
			extra.setXYZW(count, r, g * 1.02, b * 1.08, steps);
			this.bulges?.setX(count, traits.bulge);
			count++;
		}
		if (this.bulges) this.bulges.needsUpdate = true;
		for (const attribute of this.attributes) attribute.needsUpdate = true;
		this.mesh.geometry.instanceCount = count;
		this.mesh.visible = count > 0 && settings.galaxyVisibility > 0;
		set(this.mesh.material, { uGain: 1.05 * settings.galaxyVisibility, uDustAmount: settings.darkDust });
	}

	private reserve(count: number): void {
		if (count <= this.capacity) return;
		this.capacity = Math.ceil(count * 1.5);
		this.mesh.geometry.dispose();
		const ball = new SphereGeometry(1.12, 20, 14);
		const geometry = new InstancedBufferGeometry();
		geometry.index = ball.index;
		geometry.setAttribute('position', ball.getAttribute('position'));
		this.attributes = ['aPlace', 'aTurn', 'aLook', 'aExtra'].map((name) => {
			const attribute = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(DynamicDrawUsage);
			geometry.setAttribute(name, attribute);
			return attribute;
		});
		this.bulges = new InstancedBufferAttribute(new Float32Array(this.capacity), 1).setUsage(DynamicDrawUsage);
		geometry.setAttribute('aBulge', this.bulges);
		this.mesh.geometry = geometry;
	}
	private bulges: InstancedBufferAttribute | null = null;

	dispose(): void {
		this.maps.dispose();
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.galaxies.clear();
	}
}
