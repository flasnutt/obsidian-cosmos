import { NOISE } from './noise';
import { CLOUDS, SURFACE_TOOLS } from './planetSurface';

/**
 * Surfaces of real worlds. A spacecraft map gives everything it can resolve; terrain finer than
 * a map pixel is generated to match the kind of ground. One shader serves all bodies.
 */
export const REAL_BAKE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uMap, uRelief;
uniform vec3 uSeed;
uniform vec4 uTune;
uniform int uOctaves, uPass, uGround; // 0 cratered, 1 icy, 2 gas, 3 Earth, 4 dusty, 5 volcanic, 6 cloud deck, 7 pale gas without a map
uniform float uHasRelief, uGrain, uBump, uMapSize;
uniform vec3 uTintA, uTintB;
#define LOOPED_NOISE
${NOISE}
${SURFACE_TOOLS}
${CLOUDS}
vec3 mapColor(vec2 uv) { vec3 c = textureLod(uMap, uv, 0.0).rgb; return c * c; }
float mapLight(vec2 uv) { return luma(textureLod(uMap, uv, 0.0).rgb); }
vec2 toUv(vec3 p) { return vec2(atan(-p.z, p.x) / (2.0 * PI) + 0.5, asin(clamp(p.y, -1.0, 1.0)) / PI + 0.5); }

float isWater(vec3 c) { return smoothstep(0.004, 0.018, c.b - c.r) * smoothstep(0.30, 0.12, luma(c)); }

float terrain(vec3 p) {
	vec2 uv = toUv(p);
	float h = 0.0;
	if (uHasRelief > 0.5) h += (textureLod(uRelief, uv, 0.0).r - 0.5) * 1.3;
	if (uGround == 0 || uGround == 1 || uGround == 4) {
		float small = uGround == 0 ? 1.0 : 0.45;
		h += uGrain * small * (0.16 * craters(p, 34.0, 0.5) + 0.09 * craters(p, 76.0, 0.5) + 0.045 * craters(p, 170.0, 0.45));
		h += uGrain * 0.07 * fbm(p * 42.0 + uSeed, uOctaves - 3);
		// Brightness follows slopes and ridges closely enough to add a hint of relief.
		h += uBump * mapLight(uv);
	} else if (uGround == 5) {
		h += uGrain * (0.10 * ridged(p * 18.0 + uSeed, uOctaves - 3) + 0.05 * fbm(p * 60.0 + uSeed, 4)) + uBump * mapLight(uv);
	} else if (uGround == 3) {
		vec3 c = mapColor(uv);
		float land = 1.0 - isWater(c);
		float high = smoothstep(0.02, 0.16, c.r) * smoothstep(0.75, 0.3, luma(c));
		h += land * (0.10 * ridged(p * 13.0 + uSeed, uOctaves - 2) * (0.35 + high) + 0.05 * fbm(p * 60.0 + uSeed, uOctaves - 4) + 0.10 * mapLight(uv));
	}
	return h;
}

vec3 windBands(vec3 p, float y, vec3 a, vec3 b) {
	float v = 0.5 * gnoise(vec3(y * 5.0, 2.5, 0.5) + uSeed) + 0.3 * gnoise(vec3(y * 14.0, 4.5, 0.5) + uSeed) + 0.10 * fbm(p * vec3(4.0, 22.0, 4.0) + uSeed, 5);
	return mix(a, b, smoothstep(-0.4, 0.4, v));
}

void main() {
	float lon = (vUv.x - 0.5) * 2.0 * PI, lat = (vUv.y - 0.5) * PI;
	vec3 p = vec3(cos(lat) * cos(lon), sin(lat), -cos(lat) * sin(lon));
	vec3 color; float rough = 0.95, extra = 0.0;
	vec2 uv = vUv;
	if (uGround == 2) {
		// Turbulence too fine for the map, dragged along by its own bands
		vec3 q = p * vec3(1.0, 3.0, 1.0);
		vec2 push = vec2(fbm(q * 9.0 + uSeed, 6), 0.35 * fbm(q * 9.0 + uSeed.zxy, 6)) * (1.6 / uMapSize) * cos(lat);
		color = mapColor(uv + push);
		color *= 1.0 + 0.16 * uGrain * fbm(vec3(p.x, p.y * 4.0 + push.y * 60.0, p.z) * 26.0 + uSeed, uOctaves - 2);
	} else if (uGround == 7) {
		color = windBands(p, p.y, uTintA, uTintB);
	} else if (uGround == 6) {
		vec3 q = p + 0.05 * noise3(p * vec3(2.0, 5.0, 2.0) + uSeed);
		float chevron = q.y * 2.4 + 0.95 * abs(p.y);
		float n = fbm(vec3(q.x, chevron * 1.7, q.z) * 2.5 + uSeed, uOctaves) + 0.35 * fbm(q * vec3(6.0, 20.0, 6.0) + uSeed, uOctaves - 2);
		color = mix(uTintA, uTintB, smoothstep(-0.38, 0.42, n));
	} else {
		color = mapColor(uv);
		float fine = fbm(p * 90.0 + uSeed, uOctaves - 3);
		float close = clamp(uGrain, 0.0, 1.0);
		if (uGround == 3) {
			float water = isWater(color);
			// Shallow relief in the source map belongs to the sea floor, which is invisible from space.
			vec3 sea = mix(vec3(0.0025, 0.0105, 0.032), vec3(0.010, 0.050, 0.075), smoothstep(0.045, 0.14, color.b));
			color = mix(color * (1.0 + 0.30 * fine), sea, water * 0.97);
			rough = mix(0.95, 0.12, water);
			extra = cloudCover(p, 0.20);
			// Cloud fields break up into cells and streets.
			float cells = ridged(p * 38.0 + uSeed, uOctaves - 4) * 0.6 + 0.5 * fbm(p * 110.0 + uSeed, 4);
			extra = saturate(extra * (0.62 + 0.75 * cells) + 0.10 * smoothstep(0.35, 0.8, cells) * smoothstep(-0.1, 0.4, fbm(p * 5.0 + uSeed, 5)));
		} else {
			color *= 1.0 + close * (0.22 * fine + 0.16 * fbm(p * 210.0 - uSeed, 4));
			rough = uGround == 1 ? 0.6 : 0.97;
		}
		if (uGround == 5) extra = 0.0;
	}
	if (uPass == 0) { gl_FragColor = vec4(sqrt(max(color, 0.0)), rough); return; }
	vec3 n = p;
	if (uGround != 2 && uGround < 6) {
		vec3 t = normalize(cross(abs(p.y) < 0.99 ? vec3(0, 1, 0) : vec3(1, 0, 0), p)), b = cross(p, t);
		float e = max(0.0011, 2.4 / uMapSize);
		float height[3];
		for (int i = 0; i < 3 + uZero; i++) height[i] = terrain(normalize(p + e * (i == 1 ? t : i == 2 ? b : vec3(0.0))));
		n = normalize(p - 0.05 * (t * (height[1] - height[0]) + b * (height[2] - height[0])) / e);
	}
	gl_FragColor = vec4(n * 0.5 + 0.5, extra);
}`;
