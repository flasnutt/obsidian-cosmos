import {
	AdditiveBlending,
	BufferAttribute,
	BufferGeometry,
	DynamicDrawUsage,
	Line,
	Matrix4,
	Points,
	Quaternion,
	Scene,
	ShaderMaterial,
	Vector3,
	type Texture,
} from 'three';
import { realBody } from '../../core/Places';
import { BODY_IDS, bodyOf, daysSinceJ2000, moonsOf, orbitOf, orientationOf, sceneDistance, sceneRadius, type BodyId, type RealBody, type SolarScale } from '../../data/solarSystem';
import type { CosmosNode, PlanetNode, SceneNode, SystemNode } from '../../types';
import { Random, TAU, clamp } from '../../utils/MathUtils';
import { Backdrop } from '../Backdrop';
import { Glare, uncovered } from '../Glare';
import { createLight, type LightUniforms } from '../Lighting';
import { PREMULTIPLIED, PlanetBody, SphereSet, pixelRadius } from '../PlanetRenderer';
import { REAL_LOOKS } from '../RealLooks';
import type { Frame, Layers } from '../Renderer';
import { StarBody, starTint } from '../StarRenderer';
import { set, type TextureGenerator } from '../TextureGenerator';
import type { BodyView, CosmosScene } from './CosmosScene';

/** Simulated days that pass in one second at normal speed: twenty minutes. */
const DAYS_PER_SECOND = 1 / 72;
const PATH_POINTS = 360;
const BELT = 16000;

interface World {
	real: RealBody;
	view: BodyView;
	body: PlanetBody;
	host: World | null;
	path: Line<BufferGeometry, ShaderMaterial>;
	turn: Quaternion;
}

/**
 * The real Solar System at this moment. At true scale, sizes and distances keep their real
 * proportions: 1 unit is a million kilometres everywhere, from Phobos to the orbit of Pluto.
 */
export class SolarSystemScene implements CosmosScene {
	readonly layers: Layers = { back: new Scene(), volume: new Scene(), main: new Scene(), front: new Scene(), deep: true };
	readonly centre = new Vector3();
	readonly floating = true;
	private readonly spheres = new SphereSet();
	private readonly light: LightUniforms;
	private readonly star: StarBody;
	private readonly glare: Glare;
	private readonly backdrop: Backdrop;
	private readonly worlds = new Map<BodyId, World>();
	private readonly sunView: BodyView;
	private readonly dots: Points<BufferGeometry, ShaderMaterial>;
	private readonly belts: Points<BufferGeometry, ShaderMaterial>;
	/** Real time at which the clock of this scene stood at zero. */
	private epoch = 0;
	days = 0;

	constructor(
		public node: SystemNode,
		textures: TextureGenerator,
		noise: Texture,
		private readonly scale: SolarScale,
		clock: number,
	) {
		const sun = bodyOf('sun');
		const radius = sceneRadius(sun, scale);
		this.epoch = daysSinceJ2000(Date.now()) - clock * DAYS_PER_SECOND;
		this.days = daysSinceJ2000(Date.now());
		this.light = createLight(5772, radius);
		// The camera exposes for whatever it looks at, as a space probe does.
		this.light.uSunReach.value = 1e9;
		this.star = new StarBody({ ...node, traits: { ...node.traits, radius } }, noise);
		this.glare = new Glare(starTint(5772));
		this.layers.front?.add(this.glare.mesh);
		this.backdrop = new Backdrop(this.layers.back, { seed: 11, band: 0.42, stars: 1, galaxies: 0.004, real: true }, textures);
		this.sunView = { node, position: new Vector3(), radius, weight: 1000 };
		this.layers.main.add(this.star.group);

		const add = (child: PlanetNode, host: World | null): void => {
			const real = bodyOf(realBody(child) as BodyId);
			const size = sceneRadius(real, scale);
			const own: PlanetNode = { ...child, traits: { ...child.traits, radius: size, extent: size * (real.id === 'saturn' ? 2.3 : 1.3) } };
			const body = new PlanetBody(own, this.spheres, textures, this.light, real);
			const weight = real.class === 'planet' ? 500 + real.radius / 1000 : real.class === 'moon' ? real.radius / 1000 : 400;
			const world: World = { real, host, body, view: { node: child, position: body.position, radius: size, weight }, path: createPath(), turn: new Quaternion() };
			this.worlds.set(real.id, world);
			this.layers.main.add(world.path, body.group);
			for (const moon of child.children) add(moon as PlanetNode, world);
		};
		for (const child of node.children) add(child as PlanetNode, null);

		this.dots = createDots(this.worlds.size);
		this.belts = createBelts(scale);
		this.layers.main.add(this.belts, this.dots);
		this.advance(clock);
	}

	get radius(): number {
		return sceneDistance(bodyOf('pluto'), 7.4e9, this.scale);
	}

	get homeDistance(): number {
		return this.radius * 1.5;
	}

	get closest(): number {
		return this.sunView.radius * 1.25;
	}

	get drawn(): number {
		return this.worlds.size + 1;
	}

	/** The moment shown, in milliseconds since 1970. */
	get date(): number {
		return Date.UTC(2000, 0, 1, 12) + this.days * 86_400_000;
	}

	/** Jumps back to the present. */
	resetTime(clock: number): void {
		this.epoch = daysSinceJ2000(Date.now()) - clock * DAYS_PER_SECOND;
	}

	sync(node: SceneNode): void {
		void node;
	}

	private advance(clock: number): void {
		this.days = this.epoch + clock * DAYS_PER_SECOND;
		const position = new Vector3();
		const basis = new Matrix4();
		for (const world of this.worlds.values()) {
			const { real, host, body, turn } = world;
			const orbit = orbitOf(real, this.days);
			if (orbit) this.toScene(real, orbit.path(orbit.at), position);
			if (host) position.add(host.body.position);
			const { meridian, pole } = orientationOf(real, this.days);
			const x = new Vector3(...meridian);
			const y = new Vector3(...pole);
			turn.setFromRotationMatrix(basis.makeBasis(x, y, x.clone().cross(y)));
			body.place(position, turn);
		}
	}

	/** Kilometres to scene units; the compressed scale shortens distances but keeps directions. */
	private toScene(real: RealBody, [x, y, z]: readonly [number, number, number], out: Vector3): Vector3 {
		const km = Math.hypot(x, y, z);
		return out.set(x, y, z).multiplyScalar(sceneDistance(real, km, this.scale) / km);
	}

	update(frame: Frame): void {
		const { settings, origin, camera } = frame;
		this.advance(frame.clocks.orbit);
		this.light.uAmbient.value = settings.ambient * 0.6;
		this.light.uSunPos.value.copy(origin).negate();
		this.backdrop.update(frame);
		this.star.update(frame, 1);

		let nearest: World | null = null;
		let best = Infinity;
		for (const world of this.worlds.values()) {
			world.body.update(frame);
			const distance = world.body.position.distanceTo(camera.position) / world.view.radius;
			if (distance < best) {
				best = distance;
				nearest = world;
			}
		}
		for (const { body, host } of this.worlds.values()) {
			if (!host) continue;
			const p = host.body.position;
			// Earthshine is faint in truth; a little more helps to see it.
			body.host.set(p.x - origin.x, p.y - origin.y, p.z - origin.z, host.view.radius * 1.6);
			body.hostTint.set(...REAL_LOOKS[host.real.id].point);
		}
		this.castShadows(nearest, frame);
		this.drawPaths(frame, nearest);
		this.drawDots(frame);

		const shown = this.light.uSunPos.value;
		const distance = camera.position.length();
		this.glare.update(frame, shown, pixelRadius(this.sunView.radius, distance, frame), uncovered(camera.position, this.sunView.radius, [...this.worlds.values()].map(({ view }) => view)), 1);
		this.belts.position.copy(shown);
		this.belts.rotation.y = this.days * 0.0036;
		this.belts.visible = !settings.disableExpensive;
		set(this.belts.material, { uScale: Math.max(0.8, frame.pixelHeight / 1000), uView: camera.position.distanceTo(this.centre) });
	}

	/** Planet and moons of the system in view shade each other. */
	private castShadows(nearest: World | null, frame: Frame): void {
		if (!nearest || frame.settings.shadows !== 'full') {
			this.light.uOccluderCount.value = 0;
			return;
		}
		const host = nearest.host ?? nearest;
		const family = [host, ...moonsOf(host.real.id).map(({ id }) => this.worlds.get(id) as World)].sort((a, b) => b.view.radius - a.view.radius).slice(0, this.light.uOccluders.value.length);
		family.forEach(({ body, view }, i) => {
			const p = body.position;
			this.light.uOccluders.value[i]?.set(p.x - frame.origin.x, p.y - frame.origin.y, p.z - frame.origin.z, view.radius);
		});
		this.light.uOccluderCount.value = family.length;
	}

	private drawPaths(frame: Frame, nearest: World | null): void {
		const point = new Vector3();
		const home = nearest ? (nearest.host ?? nearest) : null;
		for (const world of this.worlds.values()) {
			const { path, host, real } = world;
			// Paths of moons matter only near their planet.
			const reach = host ? sceneDistance(real, real.moonOrbit?.a ?? 1, this.scale) : 0;
			const far = host ? host.body.position.distanceTo(frame.camera.position) / reach : 0;
			const fade = host ? (home === host ? clamp(1.6 - far / 26, 0, 1) : 0) : 1;
			path.visible = frame.settings.orbitLines && fade > 0;
			if (!path.visible) continue;
			const orbit = orbitOf(real, this.days);
			if (!orbit) continue;
			const attribute = path.geometry.getAttribute('position') as BufferAttribute;
			for (let i = 0; i <= PATH_POINTS; i++) {
				// Points crowd around the body, so its path runs exactly through it even up close.
				const u = i / PATH_POINTS;
				const back = (1 - u) ** 4 * TAU;
				this.toScene(real, orbit.path(orbit.at - back), point);
				if (host) point.add(host.body.position);
				point.sub(frame.origin);
				attribute.setXYZ(i, point.x, point.y, point.z);
			}
			attribute.needsUpdate = true;
			set(path.material, { uFade: fade * (host ? 0.75 : 1), uNear: world.view.radius * 1.5 });
			const [r, g, b] = REAL_LOOKS[real.id].point;
			(path.material.uniforms.uTint?.value as Vector3).set(r, g, b);
		}
	}

	/** Bodies too small to show a disc appear as points, as planets do in the night sky. */
	private drawDots(frame: Frame): void {
		const position = this.dots.geometry.getAttribute('position') as BufferAttribute;
		const color = this.dots.geometry.getAttribute('aColor') as BufferAttribute;
		let count = 0;
		for (const { body, view, real, host } of this.worlds.values()) {
			const distance = body.position.distanceTo(frame.camera.position);
			const pixels = pixelRadius(view.radius, distance, frame);
			const strength = clamp(2.2 - pixels, 0, 1) * (host ? clamp(pixels * 9, 0, 0.55) : 1);
			if (strength <= 0.01) continue;
			const p = body.position;
			position.setXYZ(count, p.x - frame.origin.x, p.y - frame.origin.y, p.z - frame.origin.z);
			color.setXYZW(count, ...REAL_LOOKS[real.id].point, strength);
			count++;
		}
		position.needsUpdate = color.needsUpdate = true;
		this.dots.geometry.setDrawRange(0, count);
		set(this.dots.material, { uScale: Math.max(0.8, frame.pixelHeight / 1000) });
	}

	*bodies(): Iterable<BodyView> {
		yield this.sunView;
		for (const { view } of this.worlds.values()) yield view;
	}

	find(id: string): BodyView | undefined {
		if (id === this.node.id) return this.sunView;
		return this.worlds.get(id.slice(this.node.id.length + 1) as BodyId)?.view;
	}

	dispose(): void {
		for (const { body, path } of this.worlds.values()) {
			body.dispose();
			path.geometry.dispose();
			path.material.dispose();
		}
		for (const points of [this.dots, this.belts]) {
			points.geometry.dispose();
			points.material.dispose();
		}
		this.star.dispose();
		this.glare.dispose();
		this.backdrop.dispose();
		this.spheres.dispose();
	}
}

/** Nodes in the Solar System that have a report, in reading order. */
export const solarOrder = (nodes: Iterable<CosmosNode>): CosmosNode[] =>
	[...nodes].filter((node) => realBody(node) !== null).sort((a, b) => BODY_IDS.indexOf(realBody(a) as BodyId) - BODY_IDS.indexOf(realBody(b) as BodyId));

function createPath(): Line<BufferGeometry, ShaderMaterial> {
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(new Float32Array((PATH_POINTS + 1) * 3), 3).setUsage(DynamicDrawUsage));
	geometry.setAttribute('aAt', new BufferAttribute(new Float32Array(PATH_POINTS + 1).map((_, i) => 1 - (1 - i / PATH_POINTS) ** 4), 1));
	const line = new Line(
		geometry,
		new ShaderMaterial({
			vertexShader: `attribute float aAt; varying float vAt; varying float vDepth; void main() { vAt = aAt; vec4 v = modelViewMatrix * vec4(position, 1.0); vDepth = -v.z; gl_Position = projectionMatrix * v; }`,
			fragmentShader: `varying float vAt; varying float vDepth; uniform float uFade, uNear; uniform vec3 uTint;
void main() { gl_FragColor = vec4(mix(vec3(0.42, 0.50, 0.62), uTint, 0.5) * (0.020 + 0.13 * pow(max(vAt, 0.0), 2.0)) * uFade * smoothstep(uNear, uNear * 6.0, vDepth), 0.0); }`,
			uniforms: { uFade: { value: 1 }, uNear: { value: 1 }, uTint: { value: new Vector3() } },
			...PREMULTIPLIED,
		}),
	);
	line.frustumCulled = false;
	line.renderOrder = 1;
	return line;
}

const POINT_FRAGMENT = `varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 > 1.0) discard; gl_FragColor = vec4(vColor * (exp(-r2 * 7.0) * 1.8 + 0.08 * exp(-r2 * 2.0)) * (1.0 - r2), 1.0); }`;

function createDots(count: number): Points<BufferGeometry, ShaderMaterial> {
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3).setUsage(DynamicDrawUsage));
	geometry.setAttribute('aColor', new BufferAttribute(new Float32Array(count * 4), 4).setUsage(DynamicDrawUsage));
	const points = new Points(
		geometry,
		new ShaderMaterial({
			blending: AdditiveBlending,
			depthWrite: false,
			transparent: true,
			uniforms: { uScale: { value: 1 } },
			vertexShader: `attribute vec4 aColor; varying vec3 vColor; uniform float uScale; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_PointSize = 9.0 * uScale; vColor = aColor.rgb * aColor.a; }`,
			fragmentShader: POINT_FRAGMENT,
		}),
	);
	points.frustumCulled = false;
	return points;
}

/** Asteroids between Mars and Jupiter with the gaps Jupiter keeps clear, and the Kuiper belt beyond Neptune. */
function createBelts(scale: SolarScale): Points<BufferGeometry, ShaderMaterial> {
	const rng = new Random(2867);
	const gaps = [2.5, 2.82, 2.95, 3.27];
	const place = new Float32Array(BELT * 3);
	const light = new Float32Array(BELT);
	const reference = bodyOf('mars');
	for (let i = 0; i < BELT; i++) {
		const inner = i < BELT * 0.62;
		let a = 0;
		do a = inner ? 2.68 + rng.gaussian() * 0.3 : 43.5 + rng.gaussian() * 2.6;
		while (inner ? a < 2.1 || a > 3.45 || gaps.some((gap) => Math.abs(a - gap) < 0.028) : a < 36 || a > 56);
		const angle = rng.next() * TAU;
		const r = a * (1 - Math.abs(rng.gaussian()) * 0.1 * Math.cos(angle * 3 + i));
		const tilt = rng.gaussian() * (inner ? 0.12 : 0.09);
		const km = sceneDistance(reference, r * 149_597_870.7, scale);
		place.set([Math.cos(angle) * km, Math.sin(tilt) * km * Math.sin(angle + i), Math.sin(angle) * km], i * 3);
		light[i] = 0.35 + rng.next() ** 6 * 2;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new BufferAttribute(place, 3));
	geometry.setAttribute('aLight', new BufferAttribute(light, 1));
	const points = new Points(
		geometry,
		new ShaderMaterial({
			blending: AdditiveBlending,
			depthWrite: false,
			transparent: true,
			uniforms: { uScale: { value: 1 }, uView: { value: 1 } },
			vertexShader: `attribute float aLight; varying vec3 vColor; uniform float uScale, uView;
void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = 2.4 * uScale;
	float far = length(position) / max(uView, 1.0); vColor = vec3(0.62, 0.57, 0.50) * aLight * 0.075 * smoothstep(0.02, 0.25, far) * smoothstep(9.0, 1.5, far); }`,
			fragmentShader: POINT_FRAGMENT,
		}),
	);
	points.frustumCulled = false;
	return points;
}
