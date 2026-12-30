import type { Archetype } from '../../types';
import { NOISE } from './noise';

/**
 * Planet maps are painted once on the GPU and then used as ordinary textures.
 * Every kind defines `terrain` (height) and `paint` (colour, roughness, extra).
 * The extra channel holds clouds, or glowing lava on volcanic worlds.
 */
/** Craters, warping and storms; shared with the surfaces of real worlds. Needs uSeed and the noise functions. */
export const SURFACE_TOOLS = /* glsl */ `
struct Surface { vec3 color; float rough; float extra; };

vec3 warp(vec3 p, float freq, float amount) { return p + amount * noise3(p * freq + uSeed); }

// Impact craters: bowl, raised rim and a faint blanket of thrown-out material.
float craters(vec3 p, float freq, float chance) {
	vec3 q = p * freq + uSeed * 1.7, i = floor(q);
	float h = 0.0;
	NEIGHBOURS {
		vec3 cell = i + NEIGHBOUR;
		vec3 rnd = hash33(cell);
		if (hash13(cell + 91.0) > chance) continue;
		vec3 centre = cell + rnd;
		centre = normalize(centre - uSeed * 1.7) * freq + uSeed * 1.7;
		float radius = 0.16 + 0.34 * rnd.y * rnd.y;
		float d = length(q - centre) / radius;
		if (d > 2.2) continue;
		float bowl = (d * d - 1.0) * 0.55 * step(d, 1.0);
		float rim = 0.32 * exp(-pow((d - 1.0) * 5.0, 2.0));
		float peak = 0.18 * exp(-d * d * 40.0) * step(0.3, radius);
		float blanket = 0.07 * exp(-(d - 1.0) * 2.5) * step(1.0, d);
		h += (max(bowl, -0.42) + rim + peak + blanket) * radius;
	}
	return h;
}

vec3 swirl(vec3 p, vec3 centre, float radius, float turns) {
	float d = length(p - centre) / radius;
	float a = turns * exp(-d * d * 2.0);
	float c = cos(a), s = sin(a);
	return p * c + cross(centre, p) * s + centre * dot(centre, p) * (1.0 - c);
}
`;

const COMMON = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSeed;
uniform vec4 uTune; // four random numbers per planet
uniform int uOctaves;
uniform int uPass; // 0 paints colour, 1 paints normals
#define LOOPED_NOISE
${NOISE}

${SURFACE_TOOLS}
`;

export const CLOUDS = /* glsl */ `
float cloudCover(vec3 p, float amount) {
	vec3 q = p;
	for (int i = 0; i < 7 + uZero; i++) {
		vec3 rnd = hash33(uSeed + float(i) * 17.0) * 2.0 - 1.0;
		vec3 c = normalize(vec3(rnd.x, sign(rnd.y) * (0.35 + 0.35 * abs(rnd.y)), rnd.z));
		q = swirl(q, c, 0.16 + 0.12 * abs(rnd.z), 3.0 * sign(c.y));
	}
	q = q * vec3(1.0, 1.5, 1.0);
	q += 0.16 * noise3(q * 2.2 + uSeed.zxy) + 0.06 * noise3(q * 6.0 - uSeed);
	float n = fbm(q * 2.4 + uSeed.yzx, uOctaves);
	float detail = ridged(q * 6.5 + uSeed, uOctaves - 2);
	float lat = abs(p.y);
	float belts = 0.16 * exp(-lat * lat * 60.0) - 0.15 * exp(-pow((lat - 0.42) * 6.0, 2.0)) + 0.16 * smoothstep(0.55, 0.85, lat);
	float c = n + belts + (detail - 0.45) * 0.28;
	return saturate(smoothstep(0.16 - amount, 0.62 - amount, c));
}
`;

const GAS = /* glsl */ `
// Zonal winds stretch turbulence along latitude; repeated warping folds it into festoons.
float flow(vec3 p, float turbulence, out vec3 q) {
	q = p;
	for (int i = 0; i < 5 + uZero; i++) {
		vec3 rnd = hash33(uSeed + float(i) * 11.0) * 2.0 - 1.0;
		vec3 c = normalize(vec3(rnd.x, clamp(rnd.y, -0.55, 0.55), rnd.z));
		float size = i == 0 ? 0.2 + 0.1 * uTune.w : 0.05 + 0.05 * abs(rnd.z);
		q = swirl(q, c, size, turbulence * 5.0);
	}
	float amp = 0.035 * turbulence;
	float freq = 3.0;
	for (int i = 0; i < 5 + uZero; i++) {
		vec3 s = q * vec3(freq, freq * 3.2, freq) + uSeed;
		q.y += amp * gnoise(s);
		q.xz += amp * 2.4 * vec2(gnoise(s + 19.0), gnoise(s - 23.0));
		freq *= 1.9; amp *= 0.56;
	}
	return q.y;
}
float bandNoise(float y, float freq) {
	return gnoise(vec3(y * freq, 0.5, 0.5) + uSeed) + 0.5 * gnoise(vec3(y * freq * 2.7, 4.5, 0.5) + uSeed);
}
`;

const FLAT = 'float terrain(vec3 p) { return 0.0; }';

const KINDS: Record<Archetype, { relief: number; code: string }> = {
	terran: {
		relief: 0.05,
		code: /* glsl */ `
${CLOUDS}
float land(vec3 p) {
	vec3 q = warp(p, 1.7, 0.32);
	return fbm(q * 1.35 + uSeed, uOctaves) + 0.10 - 0.18 * uTune.x + 0.04 * uTune.y;
}
float terrain(vec3 p) {
	float h = land(p);
	float mountains = ridged(warp(p, 3.0, 0.1) * 4.0 + uSeed.yzx, uOctaves) * smoothstep(0.02, 0.22, h);
	return h > 0.0 ? h * 0.5 + mountains * 0.55 : 0.0;
}
Surface paint(vec3 p, float h) {
	float raw = land(p);
	float lat = abs(p.y) + 0.07 * gnoise(p * 4.0 + uSeed);
	float wet = fbm(warp(p, 2.0, 0.25) * 2.1 + uSeed.zxy, 6) + 0.12 - 0.34 * exp(-pow((lat - 0.42) * 5.0, 2.0)) + 0.18 * exp(-lat * lat * 30.0);
	float fine = fbm(p * 22.0 + uSeed, 5);
	vec3 deep = vec3(0.006, 0.022, 0.062), shelf = vec3(0.018, 0.10, 0.135);
	vec3 water = mix(deep, shelf, smoothstep(-0.07, 0.0, raw) * 0.6);
	vec3 forest = vec3(0.028, 0.062, 0.018), grass = vec3(0.095, 0.115, 0.04), sand = vec3(0.36, 0.25, 0.135), rock = vec3(0.17, 0.135, 0.105);
	vec3 ground = mix(sand, grass, smoothstep(-0.16, 0.05, wet + fine * 0.15));
	ground = mix(ground, forest, smoothstep(-0.04, 0.16, wet + fine * 0.12));
	ground = mix(ground, vec3(0.13, 0.12, 0.085), smoothstep(0.55, 0.78, lat));
	ground = mix(ground, rock, smoothstep(0.24, 0.42, h));
	ground *= 0.85 + 0.5 * fine;
	float snow = smoothstep(0.78, 0.86, lat + h * 0.25 + fine * 0.05) + smoothstep(0.42, 0.5, h + lat * 0.12);
	ground = mix(ground, vec3(0.78, 0.82, 0.87), saturate(snow));
	float shore = smoothstep(-0.002, 0.004, raw);
	float ice = smoothstep(0.86, 0.90, lat + fine * 0.06);
	vec3 c = mix(water, ground, shore);
	c = mix(c, vec3(0.72, 0.78, 0.84), ice);
	return Surface(c, mix(0.12, 0.95, max(shore, ice)), cloudCover(p, 0.12 + 0.08 * uTune.z));
}`,
	},
	oceanic: {
		relief: 0.035,
		code: /* glsl */ `
${CLOUDS}
float land(vec3 p) { return fbm(warp(p, 2.6, 0.22) * 2.6 + uSeed, uOctaves) - 0.17; }
float terrain(vec3 p) { float h = land(p); return h > 0.0 ? h * 0.9 + 0.35 * ridged(p * 6.0 + uSeed, uOctaves - 2) * smoothstep(0.0, 0.1, h) : 0.0; }
Surface paint(vec3 p, float h) {
	float raw = land(p);
	float lat = abs(p.y);
	float currents = fbm(warp(p, 3.0, 0.3) * vec3(2.0, 5.0, 2.0) + uSeed, 6);
	vec3 water = mix(vec3(0.004, 0.030, 0.058), vec3(0.010, 0.060, 0.080), saturate(0.5 + currents));
	water = mix(water, vec3(0.05, 0.24, 0.23), smoothstep(-0.11, 0.0, raw) * 0.8);
	vec3 ground = mix(vec3(0.05, 0.075, 0.03), vec3(0.20, 0.16, 0.10), saturate(h * 1.8 + fbm(p * 18.0, 4) * 0.6));
	float shore = smoothstep(-0.002, 0.004, raw);
	float ice = smoothstep(0.88, 0.92, lat + 0.06 * gnoise(p * 8.0 + uSeed));
	return Surface(mix(mix(water, ground, shore), vec3(0.72, 0.8, 0.85), ice), mix(0.1, 0.95, max(shore, ice)), cloudCover(p, 0.10 + 0.1 * uTune.z));
}`,
	},
	desert: {
		relief: 0.06,
		code: /* glsl */ `
float canyons(vec3 p) { return smoothstep(0.80, 0.97, 1.0 - abs(gnoise(warp(p, 2.0, 0.35) * 1.5 + uSeed.zxy))) * smoothstep(0.0, 0.3, gnoise(p * 1.1 + uSeed)); }
float terrain(vec3 p) {
	float h = 0.6 * fbm(warp(p, 1.5, 0.25) * 1.5 + uSeed, uOctaves);
	h += 0.22 * ridged(p * 3.5 + uSeed, uOctaves) + 0.22 * craters(p, 5.0, 0.4) + 0.12 * craters(p, 13.0, 0.4) + 0.05 * craters(p, 31.0, 0.4);
	return h - 0.30 * canyons(p);
}
Surface paint(vec3 p, float h) {
	float broad = fbm(warp(p, 1.8, 0.4) * 1.6 + uSeed.yzx, 7);
	float fine = fbm(p * 26.0 + uSeed, 5);
	float streaks = fbm(warp(p, 4.0, 0.1) * vec3(5.0, 16.0, 5.0) + uSeed, 5);
	vec3 rust = mix(vec3(0.36, 0.145, 0.065), vec3(0.45, 0.255, 0.135), uTune.x);
	vec3 basalt = vec3(0.105, 0.065, 0.05), dust = vec3(0.56, 0.34, 0.20);
	vec3 c = mix(rust, basalt, smoothstep(0.02, 0.30, broad + fine * 0.25));
	c = mix(c, dust, smoothstep(0.08, 0.42, -broad + streaks * 0.4));
	c *= 0.9 + 0.55 * fine + 0.35 * h;
	c = mix(c, vec3(0.16, 0.075, 0.045), canyons(p) * 0.6);
	float cap = smoothstep(0.90, 0.935, abs(p.y) + 0.05 * gnoise(p * 7.0 + uSeed) + 0.02 * fine);
	return Surface(mix(c, vec3(0.80, 0.80, 0.79), cap), 0.95, 0.0);
}`,
	},
	cratered: {
		relief: 0.075,
		code: /* glsl */ `
float terrain(vec3 p) {
	float h = 0.35 * fbm(p * 1.8 + uSeed, uOctaves);
	h += 0.75 * craters(p, 3.0, 0.45) + 0.5 * craters(p, 7.0, 0.5) + 0.32 * craters(p, 16.0, 0.55) + 0.18 * craters(p, 37.0, 0.55) + 0.09 * craters(p, 80.0, 0.5);
	return h + 0.05 * fbm(p * 30.0, uOctaves - 3);
}
Surface paint(vec3 p, float h) {
	float plains = smoothstep(-0.05, 0.22, fbm(warp(p, 1.2, 0.3) * 1.3 + uSeed.zxy, 6));
	float fine = fbm(p * 40.0 + uSeed, 5);
	vec3 light = mix(vec3(0.30, 0.285, 0.265), vec3(0.33, 0.28, 0.23), uTune.x), dark = vec3(0.115, 0.108, 0.105);
	vec3 c = mix(light, dark, plains * 0.8) * (0.95 + 0.6 * fine + 0.5 * h);
	// Young craters throw bright rays far across the surface.
	for (int i = 0; i < 5 + uZero; i++) {
		vec3 centre = normalize(hash33(uSeed + float(i) * 5.0) * 2.0 - 1.0);
		float d = length(p - centre);
		vec3 dir = normalize(p - centre + 1e-4);
		float ray = smoothstep(0.1, 0.55, gnoise(dir * 7.0 + float(i) * 9.0 + uSeed)) * exp(-d * 4.5) + exp(-d * d * 500.0);
		c = mix(c, vec3(0.46, 0.45, 0.43), saturate(ray * 0.6));
	}
	return Surface(max(c, 0.01), 1.0, 0.0);
}`,
	},
	frozen: {
		relief: 0.03,
		code: /* glsl */ `
float cracks(vec3 p, float freq) { return pow(1.0 - abs(gnoise(warp(p, freq * 0.5, 0.18 / freq * 4.0) * freq + uSeed)), 22.0); }
float terrain(vec3 p) {
	return 0.3 * fbm(p * 2.0 + uSeed, uOctaves) + 0.12 * ridged(p * 9.0 + uSeed, uOctaves - 1) + 0.12 * craters(p, 9.0, 0.12)
		+ 0.16 * cracks(p, 3.0) + 0.10 * cracks(p + 5.0, 6.0) + 0.05 * cracks(p - 3.0, 13.0);
}
Surface paint(vec3 p, float h) {
	float stain = fbm(warp(p, 1.6, 0.4) * 1.7 + uSeed.yzx, 7);
	float lines = saturate(cracks(p, 3.0) + 0.7 * cracks(p + 5.0, 6.0) + 0.5 * cracks(p - 3.0, 13.0));
	float fine = fbm(p * 24.0 + uSeed, 5);
	vec3 ice = mix(vec3(0.60, 0.67, 0.72), vec3(0.72, 0.71, 0.66), uTune.x);
	vec3 c = mix(ice, vec3(0.43, 0.34, 0.27), smoothstep(0.06, 0.40, stain) * 0.7);
	c = mix(c, vec3(0.34, 0.215, 0.15), lines * 0.75);
	return Surface(c * (0.95 + 0.35 * fine + 0.2 * h), 0.55, 0.0);
}`,
	},
	volcanic: {
		relief: 0.06,
		code: /* glsl */ `
float veins(vec3 p) {
	vec3 q = warp(p, 2.6, 0.2);
	float a = pow(1.0 - abs(gnoise(q * 3.4 + uSeed)), 18.0), b = pow(1.0 - abs(gnoise(q * 8.0 - uSeed)), 20.0);
	return (a + 0.6 * b) * smoothstep(0.05, 0.38, fbm(p * 1.6 + uSeed.zxy, 4) + 0.1);
}
float terrain(vec3 p) { return 0.5 * fbm(p * 2.2 + uSeed, uOctaves) + 0.35 * ridged(p * 4.5 + uSeed, uOctaves) + 0.14 * craters(p, 8.0, 0.3) - 0.10 * veins(p); }
Surface paint(vec3 p, float h) {
	float broad = fbm(warp(p, 1.4, 0.5) * 1.9 + uSeed.yzx, 7);
	float fine = fbm(p * 28.0 + uSeed, 5);
	vec3 basalt = vec3(0.045, 0.04, 0.04), ash = vec3(0.15, 0.125, 0.11), sulfur = vec3(0.42, 0.31, 0.10);
	vec3 c = mix(basalt, ash, smoothstep(-0.15, 0.25, broad + fine * 0.4));
	c = mix(c, sulfur, smoothstep(0.16, 0.42, broad + fine * 0.2) * (0.25 + 0.5 * uTune.x));
	return Surface(c * (0.9 + 0.6 * fine), 0.9, saturate(veins(p) * (0.75 + fine)));
}`,
	},
	venusian: {
		relief: 0,
		code: /* glsl */ `
${GAS}
${FLAT}
Surface paint(vec3 p, float h) {
	vec3 q; float y = flow(p, 0.75, q);
	// The upper clouds race around the equator and trail back towards the poles.
	float chevron = q.y * 2.5 + 0.9 * abs(p.y);
	float n = fbm(vec3(q.x, chevron * 1.6, q.z) * 2.6 + uSeed, uOctaves);
	float fine = fbm(q * vec3(6.0, 18.0, 6.0) + uSeed, uOctaves - 2);
	vec3 c = mix(vec3(0.70, 0.545, 0.33), vec3(0.87, 0.79, 0.62), smoothstep(-0.32, 0.36, n + fine * 0.35));
	c = mix(c, vec3(0.52, 0.355, 0.185), smoothstep(0.18, 0.5, bandNoise(y, 3.0)) * 0.35);
	return Surface(c, 1.0, 0.0);
}`,
	},
	jovian: {
		relief: 0,
		code: /* glsl */ `
${GAS}
${FLAT}
Surface paint(vec3 p, float h) {
	vec3 q; float y = flow(p, 1.0, q);
	float wide = bandNoise(y, 4.2), narrow = bandNoise(y, 13.0);
	float eddies = fbm(q * vec3(7.0, 22.0, 7.0) + uSeed, uOctaves);
	float v = wide * 0.95 + narrow * 0.35 + eddies * 0.5;
	vec3 cream = vec3(0.68, 0.55, 0.40), tan3 = vec3(0.47, 0.30, 0.17), brown = vec3(0.25, 0.11, 0.055), white = vec3(0.78, 0.73, 0.65);
	if (uTune.x > 0.72) { tan3 = vec3(0.50, 0.43, 0.36); brown = vec3(0.24, 0.20, 0.18); }
	vec3 c = mix(tan3, cream, smoothstep(-0.35, 0.10, v));
	c = mix(c, white, smoothstep(0.22, 0.60, v));
	c = mix(c, brown, smoothstep(0.18, 0.62, -v));
	c = mix(c, vec3(0.40, 0.37, 0.36), smoothstep(0.62, 0.95, abs(p.y)) * 0.55);
	// One long-lived storm, always in the same hemisphere it was born in
	vec3 rnd = hash33(uSeed) * 2.0 - 1.0;
	vec3 centre = normalize(vec3(rnd.x, clamp(rnd.y, -0.55, 0.55), rnd.z));
	vec3 off = q - centre; off.y *= 1.9;
	float storm = exp(-dot(off, off) / (0.016 + 0.01 * uTune.w));
	c = mix(c, vec3(0.56, 0.235, 0.125) * (0.9 + eddies * 0.8), storm * 0.8);
	return Surface(c, 1.0, 0.0);
}`,
	},
	ringed: {
		relief: 0,
		code: /* glsl */ `
${GAS}
${FLAT}
Surface paint(vec3 p, float h) {
	vec3 q; float y = flow(p, 0.42, q);
	float v = bandNoise(y, 5.5) * 0.7 + bandNoise(y, 17.0) * 0.28 + fbm(q * vec3(5.0, 26.0, 5.0) + uSeed, uOctaves) * 0.3;
	vec3 pale = mix(vec3(0.76, 0.665, 0.47), vec3(0.70, 0.62, 0.52), uTune.x), deep = vec3(0.555, 0.435, 0.275);
	vec3 c = mix(deep, pale, smoothstep(-0.55, 0.45, v));
	c = mix(c, vec3(0.42, 0.46, 0.45), smoothstep(0.80, 0.97, abs(p.y)) * 0.6);
	return Surface(c, 1.0, 0.0);
}`,
	},
	iceGiant: {
		relief: 0,
		code: /* glsl */ `
${GAS}
${FLAT}
Surface paint(vec3 p, float h) {
	vec3 q; float y = flow(p, 0.6, q);
	float v = bandNoise(y, 3.4) * 0.65 + fbm(q * vec3(4.0, 15.0, 4.0) + uSeed, uOctaves) * 0.35;
	vec3 a = mix(vec3(0.055, 0.16, 0.40), vec3(0.25, 0.47, 0.53), uTune.x), b = mix(vec3(0.13, 0.30, 0.56), vec3(0.42, 0.63, 0.66), uTune.x);
	vec3 c = mix(a, b, smoothstep(-0.45, 0.45, v));
	float wisps = smoothstep(0.62, 0.86, ridged(q * vec3(2.2, 16.0, 2.2) + uSeed.yzx, uOctaves)) * smoothstep(0.1, 0.5, gnoise(p * 2.5 + uSeed));
	c = mix(c, vec3(0.80, 0.86, 0.90), wisps * 0.6 * (1.0 - uTune.x * 0.6));
	return Surface(c, 1.0, 0.0);
}`,
	},
};

export const PLANET_BAKE_FRAGMENT = (kind: Archetype): string => /* glsl */ `
${COMMON}
${KINDS[kind].code}
void main() {
	float lon = (vUv.x - 0.5) * 2.0 * PI, lat = (vUv.y - 0.5) * PI;
	vec3 p = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
	vec3 t = normalize(cross(abs(p.y) < 0.99 ? vec3(0, 1, 0) : vec3(1, 0, 0), p)), b = cross(p, t);
	const float e = 0.0016, relief = ${KINDS[kind].relief.toFixed(3)};
	// Height here and at two neighbouring points gives the slope.
	float height[3];
	for (int i = 0; i < 3 + uZero; i++) height[i] = terrain(normalize(p + e * (i == 1 ? t : i == 2 ? b : vec3(0.0))));
	float h = height[0];
	Surface s = paint(p, h);
	vec3 n = normalize(p - relief * (t * (height[1] - h) + b * (height[2] - h)) / e);
	gl_FragColor = uPass == 0 ? vec4(sqrt(max(s.color, 0.0)), s.rough) : vec4(n * 0.5 + 0.5, s.extra);
}`;
