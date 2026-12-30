import {
	AddEquation,
	BufferAttribute,
	BufferGeometry,
	CustomBlending,
	DoubleSide,
	DynamicDrawUsage,
	FrontSide,
	Group,
	InstancedBufferAttribute,
	InstancedBufferGeometry,
	Line,
	Matrix3,
	Mesh,
	OneFactor,
	OneMinusSrcAlphaFactor,
	Points,
	Quaternion,
	RingGeometry,
	ShaderMaterial,
	SphereGeometry,
	Vector3,
	Vector4,
	type Object3D,
} from 'three';
import type { Archetype, MoonNode, Orbit, PlanetNode } from '../types';
import { TAU, clamp, hashString } from '../utils/MathUtils';
import { LIGHTING, RINGS, type LightUniforms } from './Lighting';
import type { Frame } from './Renderer';
import type { BodyId, RealBody } from '../data/solarSystem';
import { REAL_LOOKS } from './RealLooks';
import { BLACK, disposeMaps, set, type MoonMaps, type PlanetMaps, type TextureGenerator } from './TextureGenerator';
import { NOISE } from './shaders/noise';

/** Position on an orbit around the origin at the given time. */
export function orbitPosition(orbit: Orbit, time: number, out: Vector3): Vector3 {
	const mean = orbit.phase + orbit.speed * time;
	const e = orbit.eccentricity;
	// Equation of the centre; exact enough for the small eccentricities used here.
	const angle = mean + 2 * e * Math.sin(mean) + 1.25 * e * e * Math.sin(2 * mean);
	const r = (orbit.radius * (1 - e * e)) / (1 + e * Math.cos(angle));
	const x = r * Math.cos(angle);
	const z = -r * Math.sin(angle);
	const y = -z * Math.sin(orbit.inclination);
	const flat = z * Math.cos(orbit.inclination);
	const c = Math.cos(orbit.ascendingNode);
	const s = Math.sin(orbit.ascendingNode);
	return out.set(x * c + flat * s, y, -x * s + flat * c);
}

export interface Air {
	/** Optical depth straight up, for red, green and blue. */
	depth: [number, number, number];
	haze: number;
	/** Scale height in planet radii; larger than in nature so it can be seen. */
	height: number;
	clouds: number;
}
const AIR: Partial<Record<Archetype, Air>> = {
	terran: { depth: [0.045, 0.11, 0.26], haze: 0.02, height: 0.011, clouds: 1 },
	oceanic: { depth: [0.05, 0.13, 0.27], haze: 0.03, height: 0.012, clouds: 1 },
	desert: { depth: [0.05, 0.04, 0.03], haze: 0.05, height: 0.009, clouds: 0 },
	venusian: { depth: [0.10, 0.12, 0.12], haze: 0.14, height: 0.012, clouds: 0 },
	jovian: { depth: [0.03, 0.045, 0.07], haze: 0.05, height: 0.008, clouds: 0 },
	ringed: { depth: [0.04, 0.05, 0.065], haze: 0.06, height: 0.009, clouds: 0 },
	iceGiant: { depth: [0.03, 0.08, 0.14], haze: 0.05, height: 0.01, clouds: 0 },
};

const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);

const SURFACE_VERTEX = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const SURFACE_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld;
uniform sampler2D uColor, uNormal, uColor2, uNormal2, uLights;
uniform float uCities, uGas, uSwap, uClouds, uCloudShift, uLava, uAirless, uFade, uRingSeed, uShadows, uTime;
uniform vec3 uCentre, uAir, uAxis, uHostTint;
uniform vec4 uHost;
uniform float uRadius, uRings;
uniform mat3 uSpin;
${NOISE}
${LIGHTING}
${RINGS}
vec4 pickColor(vec2 uv) { return mix(texture2D(uColor, uv), texture2D(uColor2, uv), uSwap); }
vec4 pickNormal(vec2 uv) { return mix(texture2D(uNormal, uv), texture2D(uNormal2, uv), uSwap); }
void main() {
	vec4 surface = pickColor(vUv);
	vec4 packed = pickNormal(vUv);
	vec3 albedo = surface.rgb * surface.rgb;
	vec3 up = normalize(vWorld - uCentre);
	vec3 n = normalize(uSpin * (packed.xyz * 2.0 - 1.0));
	vec3 toSun = normalize(uSunPos - vWorld), toEye = normalize(cameraPosition - vWorld);
	float day = dot(up, toSun), ndl = max(dot(n, toSun), 0.0), ndv = max(dot(n, toEye), 0.02);

	// Dusty, airless ground scatters light back evenly; dense air behaves more like matte paint.
	float seeliger = 2.0 * ndl / (ndl + ndv + 0.05);
	float diffuse = mix(ndl, ndl * 0.45 + seeliger * 0.42 * smoothstep(0.0, 0.25, ndl), uAirless);
	// Deep gas darkens towards the edge of the disc.
	diffuse *= mix(1.0, pow(ndv, 0.35), uGas);
	diffuse *= smoothstep(-0.03, 0.06, day);
	vec3 color = albedo * diffuse;

	float water = smoothstep(0.5, 0.2, surface.a);
	if (water > 0.0) {
		vec3 h = normalize(toSun + toEye);
		vec3 wn = normalize(mix(n, up, 0.7));
		float a2 = 0.028, nh = max(dot(wn, h), 0.0), k = nh * nh * (a2 - 1.0) + 1.0;
		float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(toEye, h), 0.0), 5.0);
		color += water * fresnel * a2 / (PI * k * k) * 1.3 * max(day, 0.0) / max(4.0 * ndv, 0.35);
	}

	if (uClouds > 0.0) {
		vec2 at = vUv + vec2(uCloudShift, 0.0);
		float cover = pickNormal(at).a;
		if (uShadows > 1.5) {
			vec3 east = normalize(cross(uAxis, up)), north = cross(up, east);
			vec2 shift = vec2(dot(toSun, east), dot(toSun, north)) / max(day, 0.25) * vec2(0.0016, 0.0032);
			color *= 1.0 - 0.55 * pickNormal(at + shift).a * (1.0 - cover);
		}
		float lit = smoothstep(-0.06, 0.12, day) * (max(day, 0.0) * 0.88 + 0.05);
		color = mix(color, vec3(0.83, 0.85, 0.88) * lit * (0.72 + 0.38 * cover), smoothstep(0.02, 0.95, cover) * 0.93);
	}

	// Low sun shines through more air and turns red.
	color *= exp(-uAir * (1.0 / (max(day, 0.0) + 0.09) - 0.6) * 0.8);

	float light = 1.0;
	if (uShadows > 0.5 && uRings > 0.5) {
		float t = dot(uCentre - vWorld, uAxis) / dot(toSun, uAxis);
		if (t > 0.0) light *= 1.0 - 0.88 * ringOpacity(length(vWorld + toSun * t - uCentre) / uRadius, uRingSeed, 0.006);
	}
	if (uShadows > 1.5) light *= moonShadows(vWorld);
	vec3 sun = sunlightAt(vWorld);
	color = color * sun * light + albedo * uAmbient * 0.09 * (0.6 + 0.4 * dot(n, toEye));

	if (uCities > 0.0) {
		// City lights come on at dusk and shine through thin cloud.
		float lights = texture2D(uLights, vUv).r;
		float dusk = smoothstep(0.02, -0.16, day);
		color += vec3(1.0, 0.72, 0.38) * lights * lights * dusk * uCities * (1.0 - 0.75 * pickNormal(vUv + vec2(uCloudShift, 0.0)).a);
		// Aurora ovals around both magnetic poles
		float ring = abs(asin(clamp(dot(normalize(transpose(uSpin) * up), normalize(vec3(0.05, 1.0, 0.16))), -1.0, 1.0)));
		float oval = exp(-pow((ring - 1.17 + 0.02 * gnoise(vec3(up.xz * 9.0, uTime * 0.03))) / 0.055, 2.0)) * smoothstep(0.05, -0.25, day);
		if (oval > 0.01) color += vec3(0.10, 0.62, 0.30) * oval * 0.11 * (0.4 + 0.8 * max(gnoise(vec3(up.xz * 16.0, uTime * 0.05)) + 0.3, 0.0));
	}
	if (uHost.w > 0.0) color += albedo * planetshine(vWorld, n, uHost) * uHostTint;
	if (uLava > 0.0) {
		float glow = packed.a * (0.75 + 0.25 * gnoise(vec3(vUv * 40.0, uTime * 0.15)));
		color += (vec3(1.0, 0.20, 0.03) * glow * 1.4 + vec3(1.0, 0.55, 0.15) * glow * glow * 1.6) * uLava;
	}
	gl_FragColor = vec4(color * uFade, 1.0);
}`;

const AIR_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld;
uniform vec3 uCentre, uAir; uniform float uRadius, uHaze, uHeight, uTop, uFade, uShadows;
${NOISE}
${LIGHTING}
// Uses the closest approach instead of b*b - c, which loses all precision far away.
vec2 hit(vec3 o, vec3 d, float r) { float b = dot(o, d); vec3 q = o - b * d; float h = r * r - dot(q, q); if (h < 0.0) return vec2(1e5, -1e5); h = sqrt(h); return vec2(-b - h, -b + h); }
float density(vec3 p) { return exp(-max(length(p) - 1.0, 0.0) / uHeight); }
void main() {
	vec3 o = (cameraPosition - uCentre) / uRadius, d = normalize(vWorld - cameraPosition), s = normalize(uSunPos - uCentre);
	vec2 shell = hit(o, d, uTop), ground = hit(o, d, 1.0);
	float t0 = max(shell.x, 0.0), t1 = ground.x > 0.0 && ground.x < 1e4 ? ground.x : shell.y;
	if (t1 <= t0) discard;
	const int VIEW = 12, SUN = 4;
	vec3 beta = uAir / uHeight; float hazeBeta = uHaze / uHeight;
	float mu = dot(d, s), g = 0.72;
	float rayleigh = 0.0597 * (1.0 + mu * mu) * 4.0 * PI * 0.25;
	float mie = 0.25 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
	vec3 sum = vec3(0.0); float depth = 0.0, dt = (t1 - t0) / float(VIEW);
	for (int i = 0; i < VIEW + uZero; i++) {
		vec3 p = o + d * (t0 + dt * (float(i) + 0.5));
		float here = density(p) * dt; depth += here * 0.5;
		float b = dot(p, s), closest = sqrt(max(dot(p, p) - b * b, 0.0));
		float open = b > 0.0 ? 1.0 : smoothstep(0.985, 1.012, closest);
		if (open > 0.0) {
			float far = hit(p, s, uTop).y, ds = far / float(SUN), sunDepth = 0.0;
			for (int j = 0; j < SUN + uZero; j++) sunDepth += density(p + s * ds * (float(j) + 0.5)) * ds;
			vec3 through = exp(-(beta + hazeBeta) * (depth + sunDepth));
			sum += here * open * through * (beta * rayleigh + hazeBeta * mie * 0.35);
		}
		depth += here * 0.5;
	}
	vec3 light = sunlightAt(uCentre) * (uShadows > 1.5 ? moonShadows(vWorld) : 1.0);
	float veil = 1.0 - luma(exp(-(beta + hazeBeta) * depth));
	gl_FragColor = vec4(sum * light * 1.9, veil) * uFade;
}`;

const RING_FRAGMENT = /* glsl */ `
varying vec2 vUv; varying vec3 vWorld;
uniform vec3 uCentre, uAxis, uTint; uniform float uRadius, uRingSeed, uFade, uShadows, uPixel;
${NOISE}
${LIGHTING}
${RINGS}
void main() {
	float r = length(vWorld - uCentre) / uRadius;
	float a = ringOpacity(r, uRingSeed, fwidth(r));
	if (a < 0.004) discard;
	vec3 toSun = normalize(uSunPos - vWorld), toEye = normalize(cameraPosition - vWorld);
	float sunSide = dot(toSun, uAxis), eyeSide = dot(toEye, uAxis);
	// Lit from behind, thin parts of the ring glow and dense parts turn dark.
	float reflected = 0.62 * a, transmitted = a * (1.0 - a) * 0.95;
	float light = sunSide * eyeSide > 0.0 ? reflected : transmitted;
	light += pow(max(dot(-toEye, toSun), 0.0), 9.0) * a * (1.0 - a) * 1.5;
	if (uShadows > 0.5) light *= eclipse(vWorld, vec4(uCentre, uRadius));
	vec3 tint = uTint * (0.82 + 0.36 * ringNoise(r * 26.0, uRingSeed + 7.0));
	gl_FragColor = vec4(tint * light * sunlightAt(vWorld) * 0.9 + tint * a * uAmbient * 0.05, a * 0.97) * uFade;
}`;

const premultiplied = { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor } as const;

/** One planet: surface, atmosphere and rings. Fine textures are only painted while it is large on screen. */
export class PlanetBody {
	readonly group = new Group();
	/** True position in the scene. */
	readonly position = new Vector3();
	/** Position relative to the origin used for drawing. */
	private readonly shown = new Vector3();
	private readonly orientation = new Quaternion();
	/** The planet a real moon circles, which lights its night side. */
	readonly host = new Vector4();
	readonly hostTint = new Vector3(1, 1, 1);
	/** Real world this planet shows, if any. */
	readonly model: BodyId | null;
	private readonly surface: Mesh<SphereGeometry, ShaderMaterial>;
	private readonly air: Mesh<SphereGeometry, ShaderMaterial> | null = null;
	private readonly ring: Mesh<RingGeometry, ShaderMaterial> | null = null;
	private readonly tilt = new Quaternion();
	private readonly normalMatrix = new Matrix3();
	private maps: PlanetMaps | null = null;
	private incoming: PlanetMaps | null = null;
	private swap = 0;
	private requested = 0;
	private cancel: (() => void) | null = null;
	private presence = 0;
	private leaving = false;
	/** Too small, or not painted yet: drawn as a point together with the moons. */
	isSpeck = true;
	/** Orbit radius on screen; eases towards the model when neighbours come or go. */
	private shownRadius: number;

	constructor(
		public node: PlanetNode,
		private readonly spheres: SphereSet,
		private readonly textures: TextureGenerator,
		light: LightUniforms,
		private readonly real: RealBody | null = null,
	) {
		const { archetype, tilt } = node.traits;
		this.model = real?.id ?? node.traits.model ?? null;
		const look = this.model ? REAL_LOOKS[this.model] : null;
		const ringKind = look?.rings ?? 0;
		const rings = look ? ringKind > 0 : node.traits.rings;
		this.shownRadius = node.traits.orbit.radius;
		this.tilt.setFromAxisAngle(new Vector3(Math.cos(node.traits.orbit.phase * 3), 0, Math.sin(node.traits.orbit.phase * 3)), tilt);
		const axis = new Vector3(0, 1, 0).applyQuaternion(this.tilt);
		const air = look ? look.air : AIR[archetype];
		const shared = {
			...light,
			uCentre: { value: this.shown },
			uRingKind: { value: ringKind },
			uRadius: { value: node.traits.radius },
			uAxis: { value: axis },
			uFade: { value: 0 },
			uShadows: { value: 2 },
			uRingSeed: { value: node.seed % 997 },
			uAir: { value: new Vector3(...(air?.depth ?? [0, 0, 0])) },
		};
		this.surface = new Mesh(
			spheres.far,
			new ShaderMaterial({
				vertexShader: SURFACE_VERTEX,
				fragmentShader: SURFACE_FRAGMENT,
				uniforms: {
					...shared,
					uColor: { value: BLACK },
					uNormal: { value: BLACK },
					uColor2: { value: BLACK },
					uNormal2: { value: BLACK },
					uSwap: { value: 0 },
					uClouds: { value: air?.clouds ?? 0 },
					uCloudShift: { value: 0 },
					uLava: { value: !look && archetype === 'volcanic' ? 1 : 0 },
					uAirless: { value: air && air.haze > 0.001 ? 0 : 1 },
					uGas: { value: look?.gas ? 1 : 0 },
					uCities: { value: 0 },
					uHost: { value: this.host },
					uHostTint: { value: this.hostTint },
					uLights: { value: BLACK },
					uRings: { value: rings ? 1 : 0 },
					uTime: { value: 0 },
					uSpin: { value: this.normalMatrix },
				},
			}),
		);
		this.group.add(this.surface);
		if (air) {
			const top = 1 + air.height * 6;
			this.air = new Mesh(
				spheres.far,
				new ShaderMaterial({
					vertexShader: SURFACE_VERTEX,
					fragmentShader: AIR_FRAGMENT,
					uniforms: { ...shared, uFade: { value: 0 }, uHaze: { value: air.haze }, uHeight: { value: air.height }, uTop: { value: top } },
					side: FrontSide,
					...premultiplied,
				}),
			);
			// The mesh has to enclose the shell despite its flat faces.
			this.air.scale.setScalar(top * 1.004);
			this.air.renderOrder = 2;
			this.group.add(this.air);
		}
		if (rings) {
			this.ring = new Mesh(
				new RingGeometry(1.27, look ? 2.62 : 2.34, 256, 1),
				new ShaderMaterial({
					vertexShader: SURFACE_VERTEX,
					fragmentShader: RING_FRAGMENT,
					uniforms: { ...shared, uFade: { value: 0 }, uTint: { value: ringKind > 1 || (!look && archetype === 'iceGiant') ? new Vector3(0.34, 0.36, 0.38) : new Vector3(0.80, 0.71, 0.58) } },
					side: DoubleSide,
					...premultiplied,
				}),
			);
			this.ring.quaternion.copy(this.tilt).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2));
			this.ring.renderOrder = 3;
			this.group.add(this.ring);
		}
		this.group.scale.setScalar(node.traits.radius);
		if (real?.axes) {
			// Mesh axes: x towards the prime meridian, y to the pole, z along the orbit
			this.surface.scale.set(real.axes[0], real.axes[2], real.axes[1]);
			this.air?.scale.multiply(this.surface.scale);
		}
		if (this.model === 'earth') void textures.lights().then((texture) => set(this.surface.material, { uLights: texture, uCities: 1.5 }));
	}

	/** Real bodies are placed from outside, by their orbit and rotation at a moment in time. */
	place(position: Vector3, orientation: Quaternion): void {
		this.position.copy(position);
		this.orientation.copy(orientation);
	}

	/** Orbit radius as currently shown, for the line that marks the orbit. */
	get orbitRadius(): number {
		return this.shownRadius;
	}

	get gone(): boolean {
		return this.leaving && this.presence <= 0.001;
	}

	get opacity(): number {
		return this.presence;
	}

	leave(): void {
		this.leaving = true;
	}

	update(frame: Frame): void {
		const { traits } = this.node;
		const { settings, clocks, camera } = frame;
		if (!this.real) {
			this.shownRadius += (traits.orbit.radius - this.shownRadius) * Math.min(1, frame.dt * 1.5);
			orbitPosition({ ...traits.orbit, radius: this.shownRadius }, clocks.orbit, this.position);
		}
		this.shown.copy(this.position).sub(frame.origin);
		this.group.position.copy(this.shown);
		this.group.scale.setScalar(traits.radius * (this.leaving ? 0.3 + 0.7 * this.presence : 1));

		const spin = this.surface.quaternion;
		if (this.real) {
			spin.copy(this.orientation);
			this.ring?.quaternion.copy(spin).multiply(FLAT);
			this.air?.quaternion.copy(spin);
			(this.surface.material.uniforms.uAxis?.value as Vector3).set(0, 1, 0).applyQuaternion(spin);
		} else spin.copy(this.tilt).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), traits.spin * clocks.planetSpin));
		this.group.visible = !this.isSpeck;
		this.normalMatrix.setFromMatrix4(this.surface.matrix.makeRotationFromQuaternion(spin));

		const distance = camera.position.distanceTo(this.position);
		const pixels = pixelRadius(traits.radius, distance, frame);
		this.surface.geometry = pixels > 160 ? this.spheres.near : pixels > 24 ? this.spheres.mid : this.spheres.far;
		if (this.air) this.air.geometry = this.surface.geometry;
		this.isSpeck = pixels < 1.6 || this.maps === null;
		if (pixels >= 1.6) this.chooseDetail(pixels, frame);

		const ready = !this.isSpeck;
		const goal = this.leaving ? 0 : 1;
		this.presence = clamp(this.presence + Math.sign(goal - this.presence) * frame.dt * 1.4, 0, 1);
		if (this.incoming) {
			this.swap += frame.dt * 2.5;
			if (this.swap >= 1) this.adopt();
		}
		const shadows = { off: 0, basic: 1, full: 2 }[settings.shadows];
		set(this.surface.material, {
			uFade: this.presence,
			uSwap: this.incoming ? this.swap : 0,
			uCloudShift: clocks.planetSpin * 0.00035,
			uShadows: shadows,
			uRings: this.ring && settings.rings ? 1 : 0,
			uTime: clocks.planetSpin,
		});
		this.surface.visible = ready;
		if (this.air) {
			this.air.visible = settings.atmosphere && ready && pixels > 5;
			set(this.air.material, { uFade: this.presence, uShadows: shadows });
		}
		if (this.ring) {
			this.ring.visible = settings.rings && ready;
			set(this.ring.material, { uFade: this.presence, uShadows: shadows });
		}
	}

	private chooseDetail(pixels: number, frame: Frame): void {
		const best = { low: 512, medium: 1024, high: 2048, ultra: 4096 }[frame.settings.planetTextureQuality];
		const eager = { aggressive: 0.6, balanced: 1, detailed: 1.8 }[frame.settings.levelOfDetail];
		const wanted = pixels * eager;
		let size = wanted > 260 ? 4096 : wanted > 110 ? 2048 : wanted > 45 ? 1024 : 512;
		size = Math.min(size, best, this.textures.maxSize);
		// Keep fine maps for a while; only drop them once the planet is clearly small again.
		if (size === this.requested || (size < this.requested && size * 3 > Math.min(this.requested, wanted * 14))) return;
		this.requested = size;
		this.cancel?.();
		const priority = this.node.id === frame.focusId ? 0 : 2 + 1 / (1 + pixels);
		const deliver = (maps: PlanetMaps): void => {
			if (!this.maps) {
				this.maps = maps;
				set(this.surface.material, { uColor: maps.color.texture, uNormal: maps.normal.texture });
				return;
			}
			if (this.incoming) this.adopt();
			this.incoming = maps;
			this.swap = 0;
			set(this.surface.material, { uColor2: maps.color.texture, uNormal2: maps.normal.texture });
		};
		this.cancel = this.model
			? this.textures.realPlanet(this.model, this.node.seed, size, priority, deliver)
			: this.textures.planet(this.node.traits.archetype, this.node.seed, size, priority, deliver);
	}

	private adopt(): void {
		if (!this.incoming) return;
		disposeMaps(this.maps);
		this.maps = this.incoming;
		this.incoming = null;
		set(this.surface.material, { uColor: this.maps.color.texture, uNormal: this.maps.normal.texture, uSwap: 0 });
	}

	dispose(): void {
		this.cancel?.();
		disposeMaps(this.maps);
		disposeMaps(this.incoming);
		this.surface.material.dispose();
		this.air?.material.dispose();
		this.ring?.material.dispose();
		this.ring?.geometry.dispose();
		this.group.removeFromParent();
	}
}

/** Apparent radius in rendered pixels. */
export const pixelRadius = (radius: number, distance: number, frame: Pick<Frame, 'camera' | 'pixelHeight'>): number =>
	(radius / Math.max(distance, 1e-4)) * (frame.pixelHeight / 2 / Math.tan((frame.camera.fov * Math.PI) / 360));

/** Spheres shared by all bodies of a scene. */
export class SphereSet {
	readonly near = new SphereGeometry(1, 192, 128);
	readonly mid = new SphereGeometry(1, 64, 40);
	readonly far = new SphereGeometry(1, 28, 18);

	dispose(): void {
		this.near.dispose();
		this.mid.dispose();
		this.far.dispose();
	}
}

const MOON_VERTEX = /* glsl */ `
attribute vec4 aPlace; // position and radius
attribute vec4 aTurn; // axis tilt, spin angle, texture layer, tint
attribute vec4 aHost; // the planet that may cast a shadow
varying vec2 vUv; varying vec3 vWorld, vCentre; varying vec4 vTurn, vHost; varying mat3 vSpin;
mat3 around(vec3 a, float t) { float c = cos(t), s = sin(t); vec3 k = a * (1.0 - c); return mat3(k.x * a.x + c, k.x * a.y + s * a.z, k.x * a.z - s * a.y, k.y * a.x - s * a.z, k.y * a.y + c, k.y * a.z + s * a.x, k.z * a.x + s * a.y, k.z * a.y - s * a.x, k.z * a.z + c); }
void main() {
	vUv = uv; vTurn = aTurn; vHost = aHost; vCentre = aPlace.xyz;
	vSpin = around(vec3(1, 0, 0), aTurn.x) * around(vec3(0, 1, 0), aTurn.y);
	// Small bodies are not perfectly round.
	vec3 shape = position * (1.0 + 0.05 * vec3(sin(aTurn.w * 91.0), sin(aTurn.w * 57.0), sin(aTurn.w * 23.0)) * step(aPlace.w, 0.16));
	vWorld = aPlace.xyz + vSpin * shape * aPlace.w;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}`;

const MOON_FRAGMENT = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray uColors, uNormals; uniform float uFade, uShadows;
varying vec2 vUv; varying vec3 vWorld, vCentre; varying vec4 vTurn, vHost; varying mat3 vSpin;
${NOISE}
${LIGHTING}
void main() {
	vec3 at = vec3(vUv, vTurn.z);
	vec4 surface = texture(uColors, at);
	vec3 albedo = surface.rgb * surface.rgb;
	vec3 local = texture(uNormals, at).xyz * 2.0 - 1.0;
	float close = smoothstep(0.004, 0.0008, fwidth(vUv.y));
	vec3 sphere = transpose(vSpin) * normalize(vWorld - vCentre);
	if (close > 0.0) {
		// The shared maps run out of detail up close, so finer grain is added on the fly.
		vec3 g = vec3(fbm(sphere * 60.0 + vTurn.w * 90.0, 4), fbm(sphere * 60.0 + 17.0, 4), fbm(sphere * 60.0 - 23.0, 4));
		local += g * 0.35 * close; albedo *= 1.0 + 0.5 * g.x * close;
	}
	vec3 n = normalize(vSpin * local), toSun = normalize(uSunPos - vWorld), toEye = normalize(cameraPosition - vWorld);
	float tint = vTurn.w;
	albedo *= mix(vec3(1.0), mix(vec3(1.12, 0.98, 0.84), vec3(0.88, 0.97, 1.10), fract(tint * 7.3)), 0.8) * (0.7 + 0.65 * fract(tint * 13.7));
	float ndl = max(dot(n, toSun), 0.0), ndv = max(dot(n, toEye), 0.02);
	float lit = (ndl * 0.4 + 0.85 * ndl / (ndl + ndv + 0.05)) * smoothstep(-0.02, 0.08, dot(normalize(vWorld - vCentre), toSun));
	float shade = uShadows > 0.5 && vHost.w > 0.0 ? eclipse(vWorld, vHost) : 1.0;
	vec3 light = albedo * lit * shade * sunlightAt(vWorld) + albedo * uAmbient * 0.09;
	if (vHost.w > 0.0) light += albedo * planetshine(vWorld, n, vHost) * vec3(0.95, 0.97, 1.0);
	gl_FragColor = vec4(light * uFade, 1.0);
}`;

const SPECK_VERTEX = /* glsl */ `
attribute vec4 aPlace; attribute vec4 aTurn; varying float vLight; uniform float uPixels;
${NOISE}
${LIGHTING}
void main() {
	vec4 view = viewMatrix * vec4(aPlace.xyz, 1.0);
	float px = aPlace.w * uPixels / max(-view.z, 0.001);
	vec3 toSun = normalize(uSunPos - aPlace.xyz), toEye = normalize(cameraPosition - aPlace.xyz);
	float phase = 0.5 + 0.5 * dot(toSun, toEye);
	vLight = 0.30 * phase * min(px * px * 0.8, 1.6) * luma(sunlightAt(aPlace.xyz)) * (0.7 + 0.6 * fract(aTurn.w * 13.7)) + 0.012;
	gl_PointSize = max(2.0, px * 2.0 + 1.0); gl_Position = projectionMatrix * view;
}`;
const SPECK_FRAGMENT = /* glsl */ `
varying float vLight; uniform float uFade;
void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; gl_FragColor = vec4(vec3(0.95, 0.92, 0.88) * vLight * uFade, 1.0) * smoothstep(1.0, 0.2, dot(p, p)); }`;

const PLANET_SPECK = { tilt: 0, layer: 0, tint: 0.5 };

class InstanceBatch {
	readonly place: InstancedBufferAttribute;
	readonly turn: InstancedBufferAttribute;
	readonly host: InstancedBufferAttribute;
	count = 0;

	constructor(readonly capacity: number) {
		const make = (): InstancedBufferAttribute => {
			const attribute = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
			attribute.setUsage(DynamicDrawUsage);
			return attribute;
		};
		this.place = make();
		this.turn = make();
		this.host = make();
	}

	push(p: Vector3, radius: number, moon: Pick<MoonState, 'tilt' | 'layer' | 'tint'>, spin: number, host: Vector3 | null, hostRadius: number): void {
		if (this.count >= this.capacity) return;
		const i = this.count++;
		this.place.setXYZW(i, p.x, p.y, p.z, radius);
		this.turn.setXYZW(i, moon.tilt, spin, moon.layer, moon.tint);
		this.host.setXYZW(i, host?.x ?? 0, host?.y ?? 0, host?.z ?? 0, hostRadius);
	}

	upload(): void {
		for (const attribute of [this.place, this.turn, this.host]) {
			attribute.clearUpdateRanges();
			attribute.addUpdateRange(0, this.count * 4);
			attribute.needsUpdate = true;
		}
	}
}

export interface MoonState {
	node: MoonNode;
	host: PlanetBody | null;
	position: Vector3;
	tilt: number;
	layer: number;
	tint: number;
	presence: number;
	leaving: boolean;
	/** Orbit currently shown; eases towards the model's. */
	radius: number;
}

/**
 * All notes that orbit something. Thousands of them cost three draw calls: detailed spheres,
 * simple spheres and points, chosen every frame by apparent size.
 */
export class MoonField {
	readonly objects: Object3D[];
	readonly moons = new Map<string, MoonState>();
	private near: InstanceBatch;
	private far: InstanceBatch;
	private specks: InstanceBatch;
	private readonly meshes: [Mesh<InstancedBufferGeometry, ShaderMaterial>, Mesh<InstancedBufferGeometry, ShaderMaterial>];
	private readonly points: Points<BufferGeometry, ShaderMaterial>;
	private layers = 8;
	private ready = false;
	private capacity = 0;
	private fade = 0;
	drawn = 0;

	constructor(
		private readonly spheres: SphereSet,
		light: LightUniforms,
	) {
		const material = new ShaderMaterial({
			vertexShader: MOON_VERTEX,
			fragmentShader: MOON_FRAGMENT,
			uniforms: { ...light, uColors: { value: null }, uNormals: { value: null }, uFade: { value: 0 }, uShadows: { value: 1 } },
		});
		this.meshes = [new Mesh(new InstancedBufferGeometry(), material), new Mesh(new InstancedBufferGeometry(), material)];
		this.points = new Points(
			new BufferGeometry(),
			new ShaderMaterial({
				vertexShader: SPECK_VERTEX,
				fragmentShader: SPECK_FRAGMENT,
				uniforms: { ...light, uFade: { value: 0 }, uPixels: { value: 1 } },
				...premultiplied,
			}),
		);
		this.near = this.far = this.specks = new InstanceBatch(1);
		this.objects = [...this.meshes, this.points];
		for (const object of this.objects) object.frustumCulled = false;
		this.reserve(256);
	}

	setMaps(maps: MoonMaps): void {
		set(this.meshes[0].material, { uColors: maps.color.texture, uNormals: maps.normal.texture });
		this.layers = maps.layers;
		for (const moon of this.moons.values()) moon.layer = moon.node.traits.variant % maps.layers;
		this.ready = true;
	}

	add(node: MoonNode, host: PlanetBody | null, instant: boolean): void {
		const known = this.moons.get(node.id);
		if (known) {
			known.node = node;
			known.host = host;
			known.leaving = false;
			return;
		}
		const h = hashString(node.id);
		this.moons.set(node.id, {
			node,
			host,
			position: new Vector3(),
			tilt: ((h % 100) / 100 - 0.5) * 1.2,
			layer: node.traits.variant % this.layers,
			tint: (h % 9973) / 9973,
			presence: instant ? 1 : 0,
			leaving: false,
			radius: node.traits.orbit.radius,
		});
	}

	/** Lets moons fade that are not in the set. */
	retain(ids: ReadonlySet<string>): void {
		for (const [id, moon] of this.moons) if (!ids.has(id)) moon.leaving = true;
	}

	update(frame: Frame, planets: Iterable<PlanetBody>, planetCount: number): void {
		const { settings, clocks, camera } = frame;
		this.reserve(Math.min(this.moons.size, settings.maxVisible) + planetCount);
		this.near.count = this.far.count = this.specks.count = 0;
		const bias = { aggressive: 0.6, balanced: 1, detailed: 1.7 }[settings.levelOfDetail];
		const forward = camera.getWorldDirection(new Vector3());
		const visible: [number, MoonState, number][] = [];
		for (const [id, moon] of this.moons) {
			moon.presence = clamp(moon.presence + (moon.leaving ? -1 : 1) * frame.dt * 1.2, 0, 1);
			if (moon.leaving && moon.presence === 0) {
				this.moons.delete(id);
				continue;
			}
			const { traits } = moon.node;
			moon.radius += (traits.orbit.radius - moon.radius) * Math.min(1, frame.dt * 1.5);
			const orbit = traits.orbit;
			const shown = orbit.radius;
			orbit.radius = moon.radius;
			orbitPosition(orbit, clocks.orbit, moon.position);
			orbit.radius = shown;
			if (moon.host) moon.position.add(moon.host.position);
			// Skip what lies behind the camera or far outside the picture.
			const dx = moon.position.x - camera.position.x;
			const dy = moon.position.y - camera.position.y;
			const dz = moon.position.z - camera.position.z;
			const depth = dx * forward.x + dy * forward.y + dz * forward.z;
			const distance = Math.hypot(dx, dy, dz);
			if (depth < -traits.radius || distance * 0.35 > depth + traits.radius * 2) continue;
			visible.push([distance, moon, pixelRadius(traits.radius, distance, frame) * bias]);
		}
		if (visible.length > settings.maxVisible) {
			visible.sort((a, b) => a[0] - b[0]);
			visible.length = settings.maxVisible;
		}
		for (const [, moon, pixels] of visible) {
			const batch = !this.ready || pixels < 1.4 ? this.specks : pixels > 26 ? this.near : this.far;
			const spin = moon.node.traits.spin * clocks.moonSpin + moon.tint * TAU;
			batch.push(moon.position, moon.node.traits.radius * moon.presence, moon, spin, moon.host?.position ?? null, moon.host?.node.traits.radius ?? 0);
		}
		for (const planet of planets) if (planet.isSpeck) this.specks.push(planet.position, planet.node.traits.radius * planet.opacity, PLANET_SPECK, 0, null, 0);
		this.drawn = visible.length;
		this.fade = Math.min(1, this.fade + frame.dt * 1.2);
		const batches = [this.near, this.far] as const;
		this.meshes.forEach((mesh, i) => {
			const batch = batches[i as 0 | 1];
			batch.upload();
			mesh.geometry.instanceCount = batch.count;
			mesh.visible = batch.count > 0;
		});
		this.specks.upload();
		this.points.geometry.setDrawRange(0, this.specks.count);
		this.points.visible = this.specks.count > 0;
		set(this.meshes[0].material, { uFade: this.fade, uShadows: settings.shadows === 'off' ? 0 : 1 });
		set(this.points.material, { uFade: this.fade, uPixels: pixelRadius(1, 1, frame) });
	}

	/** Moons whose shadow may fall on the planet closest to the camera. */
	occluders(host: PlanetBody): MoonState[] {
		return [...this.moons.values()].filter((moon) => moon.host === host).sort((a, b) => b.node.traits.radius - a.node.traits.radius);
	}

	private reserve(count: number): void {
		if (count <= this.capacity) return;
		this.capacity = Math.ceil(Math.max(count, 256) * 1.5);
		this.near = new InstanceBatch(Math.min(this.capacity, 512));
		this.far = new InstanceBatch(this.capacity);
		this.specks = new InstanceBatch(this.capacity);
		for (const [mesh, sphere, batch] of [[this.meshes[0], this.spheres.mid, this.near], [this.meshes[1], this.spheres.far, this.far]] as const) {
			mesh.geometry.dispose();
			const geometry = new InstancedBufferGeometry();
			geometry.index = sphere.index;
			geometry.setAttribute('position', sphere.getAttribute('position'));
			geometry.setAttribute('uv', sphere.getAttribute('uv'));
			geometry.setAttribute('aPlace', batch.place);
			geometry.setAttribute('aTurn', batch.turn);
			geometry.setAttribute('aHost', batch.host);
			mesh.geometry = geometry;
		}
		this.points.geometry.dispose();
		const geometry = new BufferGeometry();
		// Points are not instanced, so they need plain attributes over the same memory.
		const plain = (source: InstancedBufferAttribute): BufferAttribute => new BufferAttribute(source.array, 4).setUsage(DynamicDrawUsage);
		const place = plain(this.specks.place);
		const turn = plain(this.specks.turn);
		this.specks.upload = () => {
			for (const attribute of [place, turn]) {
				attribute.clearUpdateRanges();
				attribute.addUpdateRange(0, this.specks.count * 4);
				attribute.needsUpdate = true;
			}
		};
		geometry.setAttribute('position', place);
		geometry.setAttribute('aPlace', place);
		geometry.setAttribute('aTurn', turn);
		this.points.geometry = geometry;
	}

	dispose(): void {
		for (const mesh of this.meshes) mesh.geometry.dispose();
		this.meshes[0].material.dispose();
		this.points.geometry.dispose();
		this.points.material.dispose();
		for (const object of this.objects) object.removeFromParent();
		this.moons.clear();
	}
}

/** Thin lines along orbits, brightest just behind the planet. The path is computed on the GPU. */
export class OrbitLine {
	readonly line: Line<BufferGeometry, ShaderMaterial>;
	private static readonly SEGMENTS = 256;
	/** The same for every orbit: positions along the path from 0 to 1. */
	private static path: { geometry: BufferGeometry; users: number } | null = null;

	constructor(private readonly body: PlanetBody) {
		if (!OrbitLine.path) {
			const geometry = new BufferGeometry();
			geometry.setAttribute('position', new BufferAttribute(new Float32Array((OrbitLine.SEGMENTS + 1) * 3).map((_, i) => (i % 3 === 0 ? i / 3 / OrbitLine.SEGMENTS : 0)), 3));
			OrbitLine.path = { geometry, users: 0 };
		}
		OrbitLine.path.users++;
		this.line = new Line(
			OrbitLine.path.geometry,
			new ShaderMaterial({
				// Mirrors orbitPosition()
				vertexShader: /* glsl */ `varying float vAt; varying float vDepth; uniform vec4 uOrbit; uniform float uNode, uNow;
void main() {
	vAt = position.x;
	float e = uOrbit.y, m = uNow + (vAt - 1.0) * 6.28318530718;
	float a = m + 2.0 * e * sin(m) + 1.25 * e * e * sin(2.0 * m), r = uOrbit.x * (1.0 - e * e) / (1.0 + e * cos(a));
	float x = r * cos(a), z = -r * sin(a), c = cos(uNode), s = sin(uNode), flatZ = z * cos(uOrbit.z);
	vec4 v = viewMatrix * vec4(x * c + flatZ * s, -z * sin(uOrbit.z), -x * s + flatZ * c, 1.0);
	vDepth = -v.z; gl_Position = projectionMatrix * v;
}`,
				fragmentShader: `varying float vAt; varying float vDepth; uniform float uFade; uniform float uNear;
void main() { gl_FragColor = vec4(vec3(0.42, 0.50, 0.62) * (0.010 + 0.075 * pow(max(vAt, 0.0), 2.5)) * uFade * smoothstep(uNear, uNear * 6.0, vDepth), 0.0); }`,
				uniforms: { uFade: { value: 0 }, uNear: { value: 1 }, uOrbit: { value: new Vector4() }, uNode: { value: 0 }, uNow: { value: 0 } },
				...premultiplied,
			}),
		);
		this.line.frustumCulled = false;
		this.line.renderOrder = 1;
	}

	update(frame: Frame): void {
		this.line.visible = frame.settings.orbitLines && this.body.opacity > 0;
		if (!this.line.visible) return;
		const { orbit, radius } = this.body.node.traits;
		set(this.line.material, {
			uFade: this.body.opacity,
			uNear: radius * 1.5,
			uNode: orbit.ascendingNode,
			uNow: (orbit.phase + orbit.speed * frame.clocks.orbit) % TAU,
		});
		(this.line.material.uniforms.uOrbit?.value as Vector4).set(this.body.orbitRadius, orbit.eccentricity, orbit.inclination, 0);
	}

	dispose(): void {
		if (OrbitLine.path && --OrbitLine.path.users === 0) {
			OrbitLine.path.geometry.dispose();
			OrbitLine.path = null;
		}
		this.line.material.dispose();
		this.line.removeFromParent();
	}
}

export const PREMULTIPLIED = premultiplied;
