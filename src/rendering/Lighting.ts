import { Vector3, Vector4, type IUniform } from 'three';
import { blackbody } from '../utils/MathUtils';

export const MAX_OCCLUDERS = 8;

/** Uniforms shared by everything that one star shines on. The star sits at the origin of its scene. */
export interface LightUniforms {
	[name: string]: IUniform;
	uSunColor: IUniform<Vector3>;
	uSunRadius: IUniform<number>;
	/** Where the star is. Only moves in scenes that keep the camera near the origin for precision. */
	uSunPos: IUniform<Vector3>;
	/** Distance up to which light is not dimmed. */
	uSunReach: IUniform<number>;
	uAmbient: IUniform<number>;
	uOccluders: IUniform<Vector4[]>;
	uOccluderCount: IUniform<number>;
}

export function createLight(temperature: number, radius: number): LightUniforms {
	const [r, g, b] = blackbody(temperature);
	// The eye adapts to its star, so only part of the tint reaches the planets.
	const soften = (v: number): number => 0.45 + 0.55 * v;
	return {
		uSunColor: { value: new Vector3(soften(r), soften(g), soften(b)).multiplyScalar(1.45) },
		uSunRadius: { value: radius },
		uSunPos: { value: new Vector3() },
		uSunReach: { value: 30 },
		uAmbient: { value: 0.1 },
		uOccluders: { value: Array.from({ length: MAX_OCCLUDERS }, () => new Vector4()) },
		uOccluderCount: { value: 0 },
	};
}

/**
 * Light falls off with distance, but far less than the inverse square law demands: a camera
 * exposing for a distant planet would brighten it again. Eclipses use the apparent sizes of
 * star and occluder, which gives soft penumbrae without shadow maps.
 */
export const LIGHTING = /* glsl */ `
uniform vec3 uSunColor, uSunPos;
uniform float uSunRadius, uAmbient, uSunReach;
uniform vec4 uOccluders[${MAX_OCCLUDERS}];
uniform int uOccluderCount;

vec3 sunlightAt(vec3 world) { return uSunColor * mix(1.0, pow(uSunReach / max(length(world - uSunPos), uSunReach), 0.55), 0.85); }

float eclipse(vec3 world, vec4 body) {
	vec3 toSun = uSunPos - world, toBody = body.xyz - world;
	float ds = length(toSun), db = length(toBody);
	if (db >= ds || db < body.w * 1.0001) return 1.0;
	float s = uSunRadius / ds, o = body.w / db;
	// The sine stays exact for the tiny angles of true scale, where acos would not.
	float gap = dot(toSun, toBody) > 0.0 ? asin(min(length(cross(toSun / ds, toBody / db)), 1.0)) : PI;
	float cover = min(1.0, (o * o) / (s * s));
	return 1.0 - cover * (1.0 - smoothstep(abs(s - o), s + o, gap));
}
// Sunlight reflected by a planet onto the night side of its moons, as Earth lights the dark part of a crescent Moon
vec3 planetshine(vec3 world, vec3 normal, vec4 host) {
	vec3 toHost = host.xyz - world; float far = length(toHost); toHost /= far;
	vec3 fromSun = normalize(uSunPos - host.xyz);
	float phase = 0.5 - 0.5 * dot(fromSun, toHost), size = host.w / far;
	return uSunColor * (0.30 * phase * phase * min(size * size * 1.4, 0.5) * max(dot(normal, toHost), 0.0));
}
float moonShadows(vec3 world) {
	float light = 1.0;
	for (int i = 0; i < ${MAX_OCCLUDERS}; i++) { if (i >= uOccluderCount) break; light *= eclipse(world, uOccluders[i]); }
	return light;
}
`;

/** Ring opacity from the distance to the planet, in planet radii. Used for the ring and for its shadow. */
export const RINGS = /* glsl */ `
uniform int uRingKind; // 0 imagined, 1 Saturn, 2 Uranus, 3 Neptune
const float RING_IN = 1.28, RING_OUT = 2.32;
float ringNoise(float x, float seed) { float i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(hash11(i + seed), hash11(i + 1.0 + seed), f); }
// "width" is the size of a pixel on the ring; bands finer than that fade into their average.
float ringBand(float x, float seed, float freq, float width) { return mix(ringNoise(x * freq, seed), 0.5, smoothstep(0.25, 0.9, width * freq)); }
float ringEdge(float r, float a, float b, float w) { return smoothstep(a - w, a + w, r) * smoothstep(b + w, b - w, r); }
float ringLine(float r, float at, float half1, float w) { float s = max(half1, w); return exp(-pow((r - at) / s, 2.0)) * half1 / s; }
float realRings(float r, float seed, float px) {
	float w = max(px, 0.0006), sum = 0.0;
	if (uRingKind == 1) {
		// Edges measured by Cassini, in mean radii of Saturn: C, B, Cassini Division, A with the Encke and Keeler gaps, F
		float x = (r - 1.28) / 1.1;
		float grain = 0.5 * ringBand(x, seed, 90.0, px) + 0.3 * ringBand(x, seed + 9.0, 260.0, px) + 0.2 * ringBand(x, seed + 21.0, 720.0, px);
		float c = ringEdge(r, 1.282, 1.580, w) * mix(0.05, 0.17, smoothstep(1.28, 1.58, r)) * (0.6 + 0.9 * grain);
		float b = ringEdge(r, 1.580, 2.019, w) * mix(0.72, 0.97, smoothstep(1.62, 1.80, r)) * (0.80 + 0.30 * grain);
		float division = ringEdge(r, 2.019, 2.098, w) * 0.10 * (0.4 + grain);
		float a = ringEdge(r, 2.098, 2.349, w) * mix(0.62, 0.50, smoothstep(2.1, 2.3, r)) * (0.86 + 0.24 * grain);
		a *= 1.0 - 0.95 * ringLine(r, 2.294, 0.0028, w) - 0.8 * ringLine(r, 2.344, 0.0004, w);
		sum = c + b + division + a + 0.30 * ringLine(r, 2.407, 0.0016, w);
	} else if (uRingKind == 2) {
		float a = 0.85 * ringLine(r, 2.017, 0.0011, w);
		a += 0.45 * (ringLine(r, 1.650, 0.0004, w) + ringLine(r, 1.666, 0.0004, w) + ringLine(r, 1.679, 0.0004, w) + ringLine(r, 1.763, 0.0005, w) + ringLine(r, 1.800, 0.0005, w) + ringLine(r, 1.860, 0.0004, w) + ringLine(r, 1.878, 0.0004, w) + ringLine(r, 1.905, 0.0004, w));
		sum = a;
	} else {
		sum = 0.10 * ringLine(r, 2.556, 0.0010, w) + 0.06 * ringLine(r, 2.161, 0.0012, w) + 0.006 * ringEdge(r, 2.16, 2.33, w);
	}
	return saturate(sum);
}
float imaginedRings(float r, float seed, float width) {
	if (r < RING_IN || r > RING_OUT) return 0.0;
	float x = (r - RING_IN) / (RING_OUT - RING_IN);
	float broad = mix(0.30, 0.95, smoothstep(0.10, 0.34, x)) * mix(1.0, 0.62, smoothstep(0.66, 0.72, x));
	width /= RING_OUT - RING_IN;
	float bands = 0.55 * ringBand(x, seed, 22.0, width) + 0.3 * ringBand(x, seed + 40.0, 61.0, width);
	bands += 0.22 * ringBand(x, seed + 90.0, 190.0, width) + 0.14 * ringBand(x, seed + 140.0, 540.0, width);
	float a = broad * (0.28 + 0.95 * bands);
	a *= 1.0 - 0.94 * exp(-pow((x - 0.655) / 0.016, 2.0));
	a *= 1.0 - 0.9 * exp(-pow((x - 0.925) / 0.006, 2.0));
	return saturate(a) * smoothstep(0.0, 0.05, x) * smoothstep(1.0, 0.985, x);
}
float ringOpacity(float r, float seed, float width) { return uRingKind > 0 ? realRings(r, seed, width) : imaginedRings(r, seed, width); }
`;
