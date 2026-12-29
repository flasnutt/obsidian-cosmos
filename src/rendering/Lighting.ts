import { Vector3, Vector4, type IUniform } from 'three';
import { blackbody } from '../utils/MathUtils';

export const MAX_OCCLUDERS = 8;

/** Uniforms shared by everything that one star shines on. The star sits at the origin of its scene. */
export interface LightUniforms {
	[name: string]: IUniform;
	uSunColor: IUniform<Vector3>;
	uSunRadius: IUniform<number>;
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
uniform vec3 uSunColor;
uniform float uSunRadius, uAmbient;
uniform vec4 uOccluders[${MAX_OCCLUDERS}];
uniform int uOccluderCount;

vec3 sunlightAt(vec3 world) { return uSunColor * mix(1.0, pow(30.0 / max(length(world), 30.0), 0.55), 0.85); }

float eclipse(vec3 world, vec4 body) {
	vec3 toSun = -world, toBody = body.xyz - world;
	float ds = length(toSun), db = length(toBody);
	if (db >= ds || db < body.w * 1.0001) return 1.0;
	float s = uSunRadius / ds, o = body.w / db;
	float gap = acos(clamp(dot(toSun, toBody) / (ds * db), -1.0, 1.0));
	float cover = min(1.0, (o * o) / (s * s));
	return 1.0 - cover * (1.0 - smoothstep(abs(s - o), s + o, gap));
}
float moonShadows(vec3 world) {
	float light = 1.0;
	for (int i = 0; i < ${MAX_OCCLUDERS}; i++) { if (i >= uOccluderCount) break; light *= eclipse(world, uOccluders[i]); }
	return light;
}
`;

/** Ring opacity from the distance to the planet, in planet radii. Used for the ring and for its shadow. */
export const RINGS = /* glsl */ `
const float RING_IN = 1.28, RING_OUT = 2.32;
float ringNoise(float x, float seed) { float i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(hash11(i + seed), hash11(i + 1.0 + seed), f); }
// "width" is the size of a pixel on the ring; bands finer than that fade into their average.
float ringBand(float x, float seed, float freq, float width) { return mix(ringNoise(x * freq, seed), 0.5, smoothstep(0.25, 0.9, width * freq)); }
float ringOpacity(float r, float seed, float width) {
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
`;
