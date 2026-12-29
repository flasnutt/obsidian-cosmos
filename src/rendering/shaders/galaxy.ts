import { DITHER, NOISE } from './noise';

export const GALAXY_MAP_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSeed;
uniform int uType; // 0 spiral, 1 barred, 2 elliptical, 3 lenticular, 4 irregular
uniform float uArms, uPitch, uBulge, uDust, uWarmth;
#define LOOPED_NOISE
${NOISE}
// Must match armAngle() in MathUtils.ts, so solar systems sit on the arms.
float armAngle(float r) { return log(max(r, 0.02) / 0.1) / tan(uPitch); }
float armWave(float r, float a, float shift) {
	float phase = (a - armAngle(r) + shift) * uArms;
	return 0.5 + 0.5 * cos(phase);
}
void main() {
	vec2 p = (vUv - 0.5) * 2.2;
	float r = length(p), a = atan(p.y, p.x);
	vec3 q = vec3(p, 0.0) * 3.0 + uSeed;
	vec2 w = p + 0.05 * vec2(fbm(q * 1.4, 5), fbm(q * 1.4 + 9.0, 5));
	float rw = length(w), aw = atan(w.y, w.x);
	// Clumps are sheared along the direction of rotation.
	vec3 sheared = vec3(rw * 9.0, cos(aw - armAngle(rw)) * rw * 5.0, sin(aw - armAngle(rw)) * rw * 5.0) + uSeed;
	float clumps = fbm(sheared * 1.3, 8), knots = fbm(vec3(p * 17.0, 1.0) + uSeed, 6);

	vec3 oldStars = mix(vec3(1.0, 0.77, 0.52), vec3(1.0, 0.70, 0.42), uWarmth), youngStars = vec3(0.50, 0.66, 1.0), mid = vec3(0.95, 0.88, 0.80);
	vec3 light = vec3(0.0);
	float dust = 0.0;
	if (uType == 2) {
		float e = length(p * vec2(1.0, 1.0));
		light = oldStars * (1.7 * exp(-pow(e / 0.012, 0.25) * 2.1) * 9.0 + 0.55 * exp(-e * 4.2)) * smoothstep(1.08, 0.5, e);
		dust = 0.12 * uDust * smoothstep(0.45, 0.8, ridged(q * 1.5, 6)) * exp(-e * 5.0);
	} else if (uType == 4) {
		float body = fbm(q * 0.75, 7) + 0.55 - r * 1.25;
		float patches = smoothstep(0.05, 0.75, body);
		light = mix(mid, youngStars, 0.55) * patches * (0.42 + 0.9 * max(clumps, 0.0));
		light += youngStars * smoothstep(0.26, 0.6, knots + clumps * 0.5) * patches * 1.4;
		light += vec3(1.0, 0.30, 0.34) * smoothstep(0.34, 0.6, fbm(vec3(p * 8.0, 4.0) + uSeed, 6)) * patches * 1.0;
		dust = uDust * smoothstep(0.50, 0.85, ridged(q * 1.3 + 4.0, 7)) * patches * 1.6;
	} else {
		float edge = smoothstep(1.06, 0.62, r + 0.12 * clumps);
		float disc = exp(-r * 2.7) * edge;
		float wave = uType == 3 ? 0.0 : armWave(rw, aw, 0.0);
		// Real arms are ragged: they break, branch and vary in strength.
		float ragged = 0.55 + 0.75 * fbm(vec3(rw * 2.2, aw * 0.8, 3.0) + uSeed, 4) + 0.75 * clumps;
		float arm = pow(wave, 2.6) * smoothstep(0.10, 0.27, r) * edge * max(ragged, 0.0);
		float spur = pow(armWave(rw, aw * 1.0 + 0.5 * clumps, 0.55), 6.0) * 0.35 * smoothstep(0.2, 0.4, r) * edge * max(ragged, 0.0);
		light = mid * disc * (0.34 + 0.35 * clumps);
		light += mix(mid, youngStars, smoothstep(0.12, 0.55, r)) * (arm + spur) * 0.85 * (0.35 + exp(-r * 1.5));
		light += youngStars * smoothstep(0.22, 0.62, knots + 0.35 * clumps) * arm * 2.2;
		// Glowing hydrogen where stars are being born, strung along the inner edge of the arms
		float birth = smoothstep(0.28, 0.52, fbm(vec3(p * 12.0, 7.0) + uSeed, 6)) * pow(armWave(rw, aw, 0.10), 6.0);
		light += vec3(1.0, 0.27, 0.33) * birth * smoothstep(0.16, 0.3, r) * edge * 1.8;
		// Dust lanes lead the arms
		float lane = pow(armWave(rw, aw, 0.24), 7.0) * smoothstep(0.08, 0.2, r);
		float feather = smoothstep(0.42, 0.86, ridged(sheared * 0.9 + 3.0, 7));
		dust = uDust * edge * (lane * (0.7 + 0.9 * feather) * 2.4 + feather * 0.8 * smoothstep(0.08, 0.3, r)) * exp(-r * 0.9);
		if (uType == 3) dust = uDust * feather * exp(-pow((r - 0.38) * 7.0, 2.0)) * 1.3;
		if (uType == 1) {
			// A bar joins the start of both arms.
			float at = armAngle(0.24);
			vec2 b = rot2(at) * p;
			float bar = exp(-pow(b.x / 0.24, 4.0) - pow(b.y / 0.055, 2.0));
			light += oldStars * bar * 1.1;
			dust += uDust * 0.9 * exp(-pow(b.x / 0.23, 4.0)) * exp(-pow((b.y - 0.028 * sign(b.x)) / 0.013, 2.0)) * smoothstep(0.03, 0.09, abs(b.x));
		}
		float core = r / (0.05 + 0.09 * uBulge);
		light += oldStars * (2.4 * exp(-core * 1.7) + 0.38 * exp(-core * 0.75));
	}
	// Star clouds: the grain a telescope begins to resolve
	float grain = fbm(vec3(p * 60.0, 2.0) + uSeed, 5) + 0.6 * pow(max(gnoise(vec3(p * 210.0, 9.0)), 0.0), 2.0);
	light *= max(1.0 + 0.95 * grain, 0.15);
	gl_FragColor = vec4(max(light, 0.0), max(dust, 0.0));
}`;

/**
 * Gives the flat map a third dimension: light and dust are spread around the mid-plane with
 * different thickness, and dust absorbs what lies behind it. Edge-on galaxies show their dark lane this way.
 */
export const galaxyMarch = (sample: string): string => /* glsl */ `
${DITHER}
vec4 marchGalaxy(vec3 ro, vec3 rd, float round, int steps, float jitter, float dustAmount, float time) {
	// Enclosing ellipsoid
	vec3 k = vec3(1.0, round > 0.5 ? 1.45 : 2.4, 1.0) / 1.08;
	vec3 o = ro * k, d = rd * k;
	float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1.0, h = b * b - a * c;
	if (h < 0.0) return vec4(0.0);
	h = sqrt(h);
	float t0 = max((-b - h) / a, 0.0), t1 = (-b + h) / a;
	if (t1 <= t0) return vec4(0.0);
	// Most of the matter lies in a thin sheet, so half of the samples go there.
	float slab = 0.055, s0 = t0, s1 = t1;
	if (round < 0.5) {
		float ty0 = (-slab - ro.y) / rd.y, ty1 = (slab - ro.y) / rd.y;
		if (abs(rd.y) > 1e-4) { s0 = clamp(min(ty0, ty1), t0, t1); s1 = clamp(max(ty0, ty1), t0, t1); }
		else if (abs(ro.y) > slab) { s0 = s1 = t0; }
	}
	vec3 sum = vec3(0.0), through = vec3(1.0);
	int inner = steps * 3 / 4, outer = steps - inner;
	float bulgeSize = mix(0.13, 0.6, round);
	for (int part = 0; part < 3; part++) {
		float from = part == 0 ? t0 : part == 1 ? s0 : s1, to = part == 0 ? s0 : part == 1 ? s1 : t1;
		int n = part == 1 ? inner : outer / 2;
		float dt = (to - from) / float(n);
		if (dt <= 1e-5) continue;
		for (int i = 0; i < n; i++) {
			vec3 p = ro + rd * (from + dt * (float(i) + jitter));
			float r = length(p.xz);
			vec4 m = ${sample};
			float y = abs(p.y);
			float thick = 0.011 + 0.012 * r;
			float discLight = exp(-y / thick) / thick * 0.5;
			float spread = sqrt(max(bulgeSize * bulgeSize - r * r * 0.5, 0.0004)) * 0.45;
			float bulgeLight = exp(-(y * y) / (spread * spread)) / spread * 0.56;
			float inBulge = max(round, smoothstep(bulgeSize * 1.5, bulgeSize * 0.4, r));
			vec3 light = m.rgb * mix(discLight, bulgeLight, inBulge);
			float dust = m.a * exp(-y / 0.006) / 0.006 * 0.5 * dustAmount;
			vec3 absorb = exp(-dust * vec3(0.55, 0.80, 1.15) * dt * 1.35);
			sum += through * light * dt;
			through *= absorb;
		}
	}
	return vec4(sum, 1.0 - luma(through));
}`;

export const GALAXY_VOLUME_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform float uRound, uGain, uDustAmount, uFade, uLod;
uniform int uSteps;
varying vec3 vLocal;
varying vec3 vEye;
${NOISE}
${galaxyMarch('textureLod(uMap, p.xz / 2.2 + 0.5, uLod)')}
void main() {
	vec4 g = marchGalaxy(vEye, normalize(vLocal - vEye), uRound, uSteps, dither(gl_FragCoord.xy), uDustAmount, 0.0);
	gl_FragColor = vec4(g.rgb * uGain, g.a) * uFade;
}`;
