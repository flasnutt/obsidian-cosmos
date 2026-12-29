import { AdditiveBlending, BufferAttribute, BufferGeometry, CatmullRomCurve3, Points, ShaderMaterial, Vector3 } from 'three';
import { Random, clamp } from '../utils/MathUtils';
import type { Frame } from './Renderer';
import { set } from './TextureGenerator';

export interface Knot {
	position: Vector3;
	radius: number;
}

export interface WebPlan {
	/** Clusters of the vault; they become the brightest crossings. */
	knots: Knot[];
	radius: number;
	seed: number;
	/** 0 to 1, from cool to warm violet. */
	hue: number;
	count: number;
	/** Keep the web inside its radius, for a universe seen from outside. */
	bounded: boolean;
}

/** Threads of faint matter between clusters, thinning out into the voids around them. */
export class CosmicWeb {
	readonly points: Points<BufferGeometry, ShaderMaterial>;
	private readonly count: number;

	constructor({ knots: clusters, radius, seed, hue, count, bounded }: WebPlan) {
		this.count = count;
		const rng = new Random(seed + 3);
		const nodes = clusters.map((cluster) => cluster.position.clone());
		const real = nodes.length;
		// The web goes on beyond the vault's clusters.
		for (let i = 0; i < 26; i++) nodes.push(new Vector3(...rng.direction()).multiplyScalar(radius * (bounded ? rng.range(0.35, 1) : rng.range(1.1, 2.6))));
		const strands: { curve: CatmullRomCurve3; weight: number }[] = [];
		const linked = new Set<string>();
		const link = (i: number, j: number): void => {
			const key = i < j ? `${i}-${j}` : `${j}-${i}`;
			if (i === j || linked.has(key)) return;
			linked.add(key);
			const a = nodes[i] as Vector3;
			const b = nodes[j] as Vector3;
			const length = a.distanceTo(b);
			const bend = (t: number): Vector3 => a.clone().lerp(b, t).add(new Vector3(...rng.direction()).multiplyScalar(length * 0.11));
			strands.push({ curve: new CatmullRomCurve3([a, bend(0.25), bend(0.5), bend(0.75), b]), weight: length * (i < real && j < real ? 1.6 : 0.7) });
		};
		nodes.forEach((node, i) => {
			const near = nodes.map((other, j) => ({ j, d: other.distanceToSquared(node) })).sort((a, b) => a.d - b.d);
			for (const { j } of near.slice(1, i < real ? 5 : 3)) link(i, j);
		});
		const place = new Float32Array(count * 3);
		const light = new Float32Array(count);
		const point = new Vector3();
		for (let i = 0; i < count; i++) {
			let brightness: number;
			if (rng.next() < 0.26) {
				const index = Math.floor(rng.next() * nodes.length);
				const size = index < real ? (clusters[index] as Knot).radius * 0.8 + radius * 0.03 : radius * 0.07;
				point.set(...rng.direction()).multiplyScalar(size * -Math.log(1 - rng.next() * 0.97) * 0.6).add(nodes[index] as Vector3);
				brightness = 1.2;
			} else {
				const { curve } = rng.weighted(strands.map((strand) => [strand, strand.weight] as const));
				const t = rng.next();
				curve.getPoint(t, point);
				const width = radius * (0.012 + 0.03 * Math.abs(t - 0.5) ** 1.5 * 2) * (rng.next() < 0.25 ? 2.6 : 1);
				point.add(new Vector3(rng.gaussian(), rng.gaussian(), rng.gaussian()).multiplyScalar(width));
				brightness = 0.5 + 0.9 * Math.abs(t - 0.5);
			}
			// A bounded web thins out towards the edge of its universe.
			if (bounded) brightness *= 1 - Math.min(1, point.length() / radius) ** 4;
			place.set([point.x, point.y, point.z], i * 3);
			light[i] = brightness * Math.min(0.35 * (1 - rng.next()) ** -0.45, 2.5);
		}
		const geometry = new BufferGeometry();
		geometry.setAttribute('position', new BufferAttribute(place, 3));
		geometry.setAttribute('aLight', new BufferAttribute(light, 1));
		this.points = new Points(
			geometry,
			new ShaderMaterial({
				blending: AdditiveBlending,
				depthTest: false,
				depthWrite: false,
				transparent: true,
				uniforms: { uScale: { value: 1 }, uGain: { value: 1 }, uRadius: { value: radius }, uHue: { value: hue }, uDot: { value: 1 } },
				vertexShader: /* glsl */ `attribute float aLight; varying vec3 vColor; uniform float uScale, uGain, uRadius, uHue, uDot;
void main() {
	vec4 v = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * v;
	float near = clamp(uRadius * 2.0 / max(-v.z, uRadius * 0.05), 0.25, 4.0) * uDot;
	gl_PointSize = clamp(2.6 * near, 1.8, 9.0) * uScale;
	vec3 thin = mix(vec3(0.30, 0.36, 0.62), vec3(0.42, 0.34, 0.56), uHue), dense = mix(vec3(1.0, 0.82, 0.62), vec3(0.86, 0.80, 0.90), uHue);
	vColor = mix(thin, dense, smoothstep(0.3, 1.7, aLight)) * aLight * 0.34 * uGain * mix(1.0, 0.45, smoothstep(1.0, 4.0, near));
}`,
				fragmentShader: /* glsl */ `varying vec3 vColor; void main() { vec2 p = gl_PointCoord * 2.0 - 1.0; float r2 = dot(p, p); if (r2 > 1.0) discard; gl_FragColor = vec4(vColor * exp(-r2 * 2.6), 1.0); }`,
			}),
		);
		this.points.frustumCulled = false;
	}

	/** `fade` is 0 to 1. */
	update(frame: Frame, fade = 1): void {
		const { settings } = frame;
		this.points.geometry.setDrawRange(0, Math.round(this.count * clamp(settings.galaxyStarDensity, 0.1, 1)));
		set(this.points.material, { uScale: Math.max(0.8, frame.pixelHeight / 1000), uGain: settings.galaxyVisibility * fade });
	}

	dispose(): void {
		this.points.geometry.dispose();
		this.points.material.dispose();
		this.points.removeFromParent();
	}
}
