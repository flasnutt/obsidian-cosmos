import { BufferAttribute, DoubleSide, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector3 } from 'three';
import type { Edge } from '../core/LinkGraph';
import { clamp, damping, hashString } from '../utils/MathUtils';
import { PREMULTIPLIED } from './PlanetRenderer';
import type { Frame } from './Renderer';
import type { BodyView } from './scenes/CosmosScene';
import { set } from './TextureGenerator';
import { NOISE } from './shaders/noise';

const SEGMENTS = 44;
/** Threads a lit connection is spun from; a resting one is a single thread. */
const THREADS = 3;

interface String {
	from: BodyView;
	to: BodyView | null;
	towards: Vector3 | null;
	weight: number;
	seed: number;
	/** 0 at rest, 1 fully lit. */
	glow: number;
	lit: boolean;
	/** Light runs towards `to` if positive. */
	flow: number;
	/** Belongs to a folder and its note rather than to a link. */
	family: boolean;
}

/**
 * Strings between linked bodies. Each is a bundle of thin threads that arcs around the star,
 * catches its light and hides behind planets like everything else in the scene.
 */
export class ConnectionField {
	readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
	private strings: String[] = [];
	private family: String[] = [];
	private capacity = 0;
	private attributes: InstancedBufferAttribute[] = [];
	private quiet = 0;
	private lit: ReadonlySet<string> = new Set();
	private readonly touched = new Set<string>();

	constructor(
		private readonly reach: number,
		starRadius: number,
		tint: Vector3,
	) {
		this.mesh = new Mesh(
			new InstancedBufferGeometry(),
			new ShaderMaterial({
				side: DoubleSide,
				uniforms: { uTime: { value: 0 }, uPixel: { value: 0.001 }, uGain: { value: 1 }, uQuiet: { value: 0 }, uTint: { value: tint }, uReach: { value: reach }, uStar: { value: starRadius } },
				vertexShader: /* glsl */ `
attribute vec2 aStrip; attribute vec4 aFrom, aTo, aState, aLook; // glow, flow, seed, thread | weight, open end, family, -
uniform float uTime, uPixel, uReach, uStar;
varying vec2 vStrip; varying vec4 vState, vLook; varying float vLight, vNear;
vec3 path(float t) {
	vec3 a = aFrom.xyz, b = aTo.xyz, line = b - a; float len = max(length(line), 1e-5), seed = aState.z;
	vec3 along = line / len, middle = (a + b) * 0.5;
	// Bow away from the centre, as a field line does, and clear the star itself.
	vec3 out1 = length(middle) > 1e-4 ? normalize(middle + vec3(0.0, uReach * 0.02, 0.0)) : vec3(0.0, 1.0, 0.0);
	vec3 lift = normalize(out1 * 0.75 + vec3(0.0, 0.8 * (fract(seed * 7.3) > 0.5 ? 1.0 : -0.65), 0.0));
	float closest = length(a + along * clamp(-dot(a, along), 0.0, len));
	float bow = len * (0.10 + 0.07 * fract(seed * 3.7)) + 1.5 * max(uStar * 2.4 - closest, 0.0);
	if (aLook.z > 0.5) bow = len * 0.10;
	vec3 p = a + line * t + lift * bow * 4.0 * t * (1.0 - t);
	// Threads wind around each other and breathe slowly.
	vec3 n1 = normalize(cross(along, lift) + 1e-5), n2 = cross(along, n1);
	float turn = 6.2831853 * (t * (2.0 + 2.0 * fract(seed * 5.1)) + aState.w / 3.0) + uTime * 0.10 + seed * 40.0;
	float wide = (aLook.z > 0.5 ? 0.0012 : 0.0022) * len * sin(3.14159 * t);
	return p + (n1 * cos(turn) + n2 * sin(turn)) * wide + n1 * sin(t * 6.0 + uTime * 0.07 + seed * 30.0) * len * 0.004 * sin(3.14159 * t);
}
void main() {
	float len = max(length(aTo.xyz - aFrom.xyz), 1e-5);
	// Begin and end just above the surfaces
	float t0 = min(aFrom.w * 1.02 / len, 0.45), t1 = 1.0 - min(aTo.w * 1.02 / len, 0.45);
	float t = mix(t0, t1, aStrip.x);
	vec3 here = path(t), ahead = path(min(t + 0.01, 1.0)), behind = path(max(t - 0.01, 0.0));
	vec3 toEye = cameraPosition - here; float far = length(toEye);
	vec3 side = normalize(cross(ahead - behind, toEye) + 1e-7);
	float glow = aState.x, width = far * uPixel * (0.62 + 0.05 * min(aLook.x, 6.0) + 0.55 * glow);
	vStrip = aStrip; vState = aState; vLook = aLook;
	// Threads shine in the light of the star and fade in the deep.
	vLight = mix(0.35, 1.0, exp(-length(here) / (uReach * 0.6)));
	vNear = smoothstep(0.0, 0.03, far / uReach);
	gl_Position = projectionMatrix * viewMatrix * vec4(here + side * aStrip.y * width * 1.6, 1.0);
}`,
				fragmentShader: /* glsl */ `
uniform float uTime, uGain, uQuiet; uniform vec3 uTint;
varying vec2 vStrip; varying vec4 vState, vLook; varying float vLight, vNear;
${NOISE}
void main() {
	float glow = vState.x, t = vStrip.x, seed = vState.z * 50.0;
	float across = exp(-vStrip.y * vStrip.y * 5.0) * smoothstep(1.0, 0.7, abs(vStrip.y));
	// Density varies along a thread; bright grains drift through it even at rest.
	float grain = 0.55 + 0.45 * gnoise(vec3(t * 14.0 - uTime * 0.12, seed, 0.0));
	float mote = pow(0.5 + 0.5 * gnoise(vec3(t * 5.0 - uTime * 0.09 * vState.y, seed, 3.0)), 7.0) * 2.2;
	float run = fract(t * 1.6 * vState.y - uTime * 0.42 + seed);
	float pulse = exp(-pow((run - 0.5) / 0.030, 2.0)) * 1.6 + (run < 0.5 ? exp((run - 0.5) / 0.11) : 0.0) * 0.45;
	float ends = smoothstep(0.0, 0.06, t) * (vLook.y > 0.5 ? pow(1.0 - t, 1.3) : smoothstep(1.0, 0.94, t));
	float rest = (0.060 + 0.022 * min(vLook.x, 8.0)) * (grain + mote) * vLight * (1.0 - 0.82 * uQuiet) * (vLook.z > 0.5 ? 0.0 : 1.0) * (1.0 - glow);
	float shine = glow * (0.13 + 0.13 * grain + 0.85 * pulse) * (vLook.z > 0.5 ? 0.45 : 1.0);
	vec3 cool = mix(vec3(0.50, 0.60, 0.78), uTint, 0.35), warm = mix(uTint, vec3(0.80, 0.90, 1.0), 0.45);
	gl_FragColor = vec4((cool * rest + warm * shine) * across * ends * vNear * uGain, 0.0);
}`,
				...PREMULTIPLIED,
			}),
		);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = 4;
		this.reserve(64);
	}

	/** Ids of every body at the end of a lit string, for labels. */
	get connected(): ReadonlySet<string> {
		return this.touched;
	}

	/** Takes over a new set of connections; strings that stay keep their glow. */
	sync(edges: Edge[], families: [string, string][], find: (id: string) => BodyView | undefined, limit: number): void {
		const old = new Map([...this.strings, ...this.family].map((item) => [`${item.from.node.id}|${item.to?.node.id ?? item.seed}`, item.glow]));
		const make = (from: BodyView, to: BodyView | null, towards: Vector3 | null, weight: number, family: boolean): String => {
			const seed = (hashString(`${from.node.id}${to?.node.id ?? towards?.toArray().join()}`) % 10007) / 10007;
			return { from, to, towards, weight, seed, glow: old.get(`${from.node.id}|${to?.node.id ?? seed}`) ?? 0, lit: false, flow: 1, family };
		};
		this.strings = edges.flatMap((edge) => {
			const from = find(edge.a);
			const to = edge.b ? find(edge.b) : null;
			return from && to !== undefined ? [make(from, to, edge.towards && new Vector3(...edge.towards), edge.weight, false)] : [];
		});
		this.family = families.flatMap(([a, b]) => {
			const from = find(a);
			const to = find(b);
			return from && to ? [make(from, to, null, 1, true)] : [];
		});
		this.limit = limit;
		this.highlight(this.lit);
	}
	private limit = 1500;

	/** Lights every string that touches one of the bodies. An empty set lets all of them rest. */
	highlight(ids: ReadonlySet<string>): void {
		this.lit = ids;
		this.touched.clear();
		for (const item of [...this.strings, ...this.family]) {
			const start = ids.has(item.from.node.id);
			const end = item.to !== null && ids.has(item.to.node.id);
			item.lit = start || end;
			if (!item.lit) continue;
			item.flow = start ? 1 : -1;
			this.touched.add(item.from.node.id);
			if (item.to) this.touched.add(item.to.node.id);
		}
	}

	/** True while strings are changing, so a paused scene keeps drawing. */
	get busy(): boolean {
		return this.moving;
	}
	private moving = false;

	update(frame: Frame, gain: number): void {
		const { settings, origin } = frame;
		this.mesh.visible = gain > 0;
		if (!this.mesh.visible) return;
		let litCount = 0;
		for (const item of this.strings) if (item.lit) litCount++;
		const rise = damping(7, frame.dt);
		const fall = damping(3.2, frame.dt);
		const wanted = this.lit.size > 0 ? 1 : 0;
		this.quiet += (wanted - this.quiet) * (wanted ? rise : fall);
		this.moving = Math.abs(wanted - this.quiet) > 0.01;
		let count = 0;
		const drawn: String[] = [];
		this.strings.forEach((item, i) => {
			if (i < this.limit || item.lit || item.glow > 0.01) drawn.push(item);
		});
		for (const item of this.family) if (item.lit || item.glow > 0.01) drawn.push(item);
		this.reserve(drawn.length * THREADS);
		const [from, to, state, look] = this.attributes as [InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute, InstancedBufferAttribute];
		for (const item of drawn) {
			item.glow += ((item.lit ? 1 : 0) - item.glow) * (item.lit ? rise : fall);
			if (Math.abs((item.lit ? 1 : 0) - item.glow) > 0.01) this.moving = true;
			const a = item.from.position;
			let [bx, by, bz, size] = [0, 0, 0, 0];
			if (item.to) {
				[bx, by, bz] = item.to.position.toArray();
				size = item.to.radius;
			} else if (item.towards) {
				const { x, y, z } = item.towards;
				[bx, by, bz] = [a.x + x * this.reach * 1.7, a.y + y * this.reach * 1.7, a.z + z * this.reach * 1.7];
			}
			const threads = item.glow > 0.03 ? THREADS : 1;
			for (let k = 0; k < threads; k++) {
				from.setXYZW(count, a.x - origin.x, a.y - origin.y, a.z - origin.z, item.from.radius);
				to.setXYZW(count, bx - origin.x, by - origin.y, bz - origin.z, size);
				state.setXYZW(count, k === 0 ? item.glow : item.glow * 0.7, item.flow, item.seed, k);
				look.setXYZW(count, Math.log2(1 + item.weight), item.to ? 0 : 1, item.family ? 1 : 0, 0);
				count++;
			}
		}
		for (const attribute of this.attributes) {
			attribute.clearUpdateRanges();
			attribute.addUpdateRange(0, count * 4);
			attribute.needsUpdate = true;
		}
		this.mesh.geometry.instanceCount = count;
		this.mesh.visible = count > 0;
		set(this.mesh.material, {
			uTime: frame.clocks.star,
			uPixel: (2 * Math.tan((frame.camera.fov * Math.PI) / 360)) / frame.pixelHeight,
			uGain: gain * clamp(1.25 - this.strings.length / 6000, 0.45, 1.1) * (litCount > 12 ? Math.max(0.42, (12 / litCount) ** 0.3) : 1) * (settings.disableExpensive ? 0.8 : 1),
			uQuiet: this.quiet,
		});
	}

	private reserve(count: number): void {
		if (count <= this.capacity) return;
		this.capacity = Math.ceil(count * 1.4);
		this.mesh.geometry.dispose();
		const geometry = new InstancedBufferGeometry();
		const strip = new Float32Array((SEGMENTS + 1) * 4);
		const index: number[] = [];
		for (let i = 0; i <= SEGMENTS; i++) {
			strip.set([i / SEGMENTS, -1, i / SEGMENTS, 1], i * 4);
			if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
		}
		geometry.setIndex(index);
		geometry.setAttribute('aStrip', new BufferAttribute(strip, 2));
		this.attributes = ['aFrom', 'aTo', 'aState', 'aLook'].map((name) => {
			const attribute = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(DynamicDrawUsage);
			geometry.setAttribute(name, attribute);
			return attribute;
		});
		this.mesh.geometry = geometry;
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.mesh.material.dispose();
		this.mesh.removeFromParent();
	}
}
