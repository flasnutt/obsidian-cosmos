import { DITHER, NOISE } from './noise';

/**
 * Face-on map of a galaxy: light in rgb, dust in alpha, stored as fourth roots to keep faint outskirts and bright cores.
 * It is built the way galaxies are: an old, smooth disc and bulge; a wave that gathers gas into
 * arms; dust where gas piles up in front of the wave; young blue stars and glowing hydrogen behind it.
 */
export const GALAXY_MAP_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSeed;
uniform int uType; // 0 spiral, 1 barred, 2 elliptical, 3 lenticular, 4 irregular
uniform float uArms, uPitch, uBulge, uDust, uWarmth, uBar, uContrast, uPatch, uBirth, uRing, uRingWidth, uLopsided, uCompanion;
#define LOOPED_NOISE
${NOISE}
// Must match armAngle() in MathUtils.ts, so solar systems sit on the arms.
float armAngle(float r) { return log(max(r, 0.02) / 0.1) / tan(uPitch); }

// Coordinates that follow the rotation, so everything built on them is drawn out along the arms.
vec3 swept(float r, float a, float lengthwise, float across) {
	float t = a - armAngle(r);
	return vec3(log(max(r, 0.01)) * across, cos(t) * lengthwise, sin(t) * lengthwise);
}
float wave(float r, float a, float shift, float sharp) { return pow(0.5 + 0.5 * cos((a - armAngle(r) + shift) * uArms), sharp); }

void main() {
	vec2 p = (vUv - 0.5) * 2.2;
	vec3 s = uSeed;
	// Tides and neighbours leave no galaxy perfectly round.
	p += uLopsided * vec2(0.10, -0.06) * dot(p, p);
	vec2 bend = vec2(fbm(vec3(p * 1.7, 0.0) + s, 4), fbm(vec3(p * 1.7, 5.0) + s, 4));
	vec2 fineBend = vec2(fbm(vec3(p * 7.0, 1.0) + s, 5), fbm(vec3(p * 7.0, 6.0) + s, 5));
	vec2 w = p + bend * (0.05 + 0.07 * uPatch) + fineBend * 0.016;
	float r = length(p), rw = length(w), a = atan(w.y, w.x);
	vec3 oldTint = mix(vec3(1.0, 0.80, 0.56), vec3(1.0, 0.70, 0.43), uWarmth), midTint = vec3(1.0, 0.91, 0.80), youngTint = vec3(0.52, 0.68, 1.0);
	vec3 light = vec3(0.0); float dust = 0.0;

	// Texture at every scale: star clouds, associations, clusters
	float clouds = fbm(swept(rw, a, 1.6, 3.0) + s, 6);
	float flocks = ridged(swept(rw, a, 2.4 + 2.0 * uPatch, 6.5) + s * 1.3, 6);
	float grain = fbm(vec3(p * 46.0, 2.0) + s, 6);
	float clusters = pow(saturate(gnoise(vec3(p * 95.0, 9.0) + s) * 0.9 + 0.12), 5.0) + 1.6 * pow(saturate(gnoise(vec3(p * 210.0, 3.0) + s) * 0.95 + 0.05), 7.0);
	float web = ridged(vec3(w * 9.0, 4.0) + s, 8), veil = ridged(vec3(w * 21.0, 8.0) - s, 7);

	if (uType == 2) {
		float e = length(p);
		light = vec3(0.0);
		// Thousands of globular clusters surround giant ellipticals.
		light += oldTint * pow(saturate(gnoise(vec3(p * 130.0, 1.0) + s)), 9.0) * exp(-e * 2.6) * 4.0;
		if (uRing > 0.0) {
			float band = exp(-pow((r - uRing * 0.72) / 0.17, 2.0)) * smoothstep(0.0, 0.10, r);
			dust = uDust * band * (0.55 + 1.7 * smoothstep(0.35, 0.8, web * 0.6 + veil * 0.45)) * 1.7;
			float edge = exp(-pow((r - uRing * 1.12) / 0.05, 2.0));
			light += (youngTint * clusters * 2.6 + vec3(1.0, 0.30, 0.34) * pow(saturate(gnoise(vec3(p * 60.0, 5.0) + s) + 0.1), 5.0) * 2.0) * edge * uBirth;
		}
	} else {
		bool irregular = uType == 4;
		float edge = smoothstep(1.04, 0.50, r + 0.16 * bend.x + 0.05 * clouds);
		float start = max(0.09, uBar * 0.92);
		// The density wave, broken up by the galaxy's own irregularity
		float strength = saturate(0.55 + 1.1 * clouds + 0.4 * fbm(vec3(p * 2.4, 11.0) + s, 3));
		float arm = wave(rw, a, 0.0, 1.8) * mix(1.0, strength, 0.35 + 0.65 * uPatch);
		float ridge = wave(rw, a, 0.10, 7.0) * strength;
		float on = smoothstep(start * 0.75, start * 1.35, r) * edge;
		arm *= on; ridge *= on;
		// Short arm fragments between the main arms
		float bits = smoothstep(0.42, 0.82, flocks) * on * (0.18 + 0.82 * uPatch);
		float gas = mix(0.10, 1.0, uContrast) * arm + bits * mix(0.65, 0.25, uContrast);
		if (irregular) {
			float body = smoothstep(-0.10, 0.55, fbm(vec3(p * 1.9, 3.0) + s, 6) + 0.62 - r * 1.25);
			gas = body * (0.25 + 1.1 * max(clouds + 0.25, 0.0) + bits); ridge = body * smoothstep(0.1, 0.5, fbm(vec3(p * 4.2, 6.0) + s, 5)); edge = body;
		}
		float ring = uRing > 0.0 ? exp(-pow((r - uRing + 0.03 * clouds) / uRingWidth, 2.0)) : 0.0;
		float ringGas = ring * (0.45 + 1.0 * strength);

		// Old stars: a smooth disc that hardly notices the arms
		float disc = exp(-r * (irregular ? 2.4 : 3.6)) * edge;
		light = mix(midTint, oldTint, smoothstep(0.55, 0.05, r)) * disc * (0.36 + 0.40 * arm) * (1.0 + 0.45 * grain);
		light += midTint * 0.012 * exp(-r * 1.8) * edge;

		// Middle-aged stars fill the arms, young blue ones string along their crest
		float fall = 0.30 + 0.95 * exp(-r * 2.0);
		light += mix(midTint, youngTint, smoothstep(0.08, 0.50, r)) * gas * fall * (0.22 + 0.55 * max(clouds + 0.2, 0.0) + 0.75 * max(grain, 0.0));
		float crest = ridge + 0.35 * bits + ringGas * 0.8 * step(0.5, uBirth + 0.2);
		light += youngTint * crest * fall * (0.16 + 2.6 * smoothstep(0.05, 0.55, grain) + 13.0 * clusters) * (0.25 + 0.95 * uBirth);
		light += youngTint * ringGas * uBirth * (0.30 + 2.4 * clusters + 0.8 * max(grain, 0.0));

		// Hydrogen glows in small knots, a few of them giant
		float seeds = pow(saturate(gnoise(vec3(p * 48.0, 5.0) + s) * 1.05 + 0.02), 6.0) + 0.9 * pow(saturate(gnoise(vec3(p * 120.0, 7.0) + s) * 1.05), 5.0);
		float birth = seeds * (0.35 + 0.9 * saturate(grain + 0.4)) * (wave(rw, a, 0.17, 5.0) * on * strength + 0.45 * bits + ring * 0.7 + (irregular ? ridge * 0.8 : 0.0));
		light += mix(vec3(1.0, 0.27, 0.32), vec3(1.0, 0.52, 0.55), saturate(seeds)) * birth * uBirth * fall * 21.0;

		// Dust: lanes in front of the crest, feathers crossing the arms, fine threads everywhere
		float lane = wave(rw, a, 0.30, 9.0) * on * mix(0.45, 1.5, uContrast) * smoothstep(-0.4, 0.3, clouds + 0.2);
		float inner = wave(rw, a, 0.42, 5.0) * on * 0.45;
		float feather = smoothstep(0.42, 0.86, web * 0.62 + veil * 0.42);
		dust = lane * (0.55 + 1.5 * feather) * 2.4 + (gas * 0.75 + inner + 0.10) * edge * feather * 2.1 + 0.5 * gas * smoothstep(0.55, 0.95, veil);
		dust += smoothstep(0.30, 0.06, r) * smoothstep(0.015, 0.06, r) * feather * 1.1;
		dust *= exp(-r * 0.8) * (irregular ? 0.7 : 1.0);
		// Lenticulars used up their gas: a plain old disc remains.
		if (uType == 3) light = midTint * disc * (0.55 + 0.25 * grain) + light * 0.05;
		if (uType == 3) dust = ring * (0.9 + 0.9 * feather) * 7.0 + feather * 0.35 * exp(-pow((r - 0.45) * 5.0, 2.0));
		else if (uRing > 0.0) dust += ring * feather * 1.4;

		if (uBar > 0.0) {
			// A bar of old stars ends where the arms begin; dust lanes run straight along its leading edges.
			vec2 b = rot2(armAngle(start)) * p;
			float len = uBar * (irregular ? 0.8 : 1.0), across = len * (irregular ? 0.34 : 0.22);
			float bar = exp(-pow(abs(b.x) / len, 3.5)) * exp(-pow(abs(b.y) / across, 1.5));
			light += oldTint * bar * (irregular ? 0.35 : 0.95) * (1.0 + 0.25 * grain) * (0.45 + 0.9 * exp(-abs(b.x) / len * 1.4));
			float side = b.y - across * 0.42 * sign(b.x) * smoothstep(0.0, len * 0.25, abs(b.x));
			dust += uDust * 2.4 * exp(-pow(side / (across * 0.13), 2.0)) * smoothstep(len * 0.08, len * 0.3, abs(b.x)) * smoothstep(len * 1.05, len * 0.8, abs(b.x)) * (0.5 + feather);
		}
		dust *= uDust;
		if (uCompanion > 0.0) {
			vec2 c = p - vec2(cos(armAngle(0.86)), sin(armAngle(0.86))) * 0.87; float q = length(c * vec2(1.0, 1.15));
			light += oldTint * (2.2 * exp(-pow(q / 0.010, 0.5) * 1.4) + 0.22 * exp(-q * 17.0)) * uCompanion;
		}
	}
	gl_FragColor = sqrt(sqrt(clamp(vec4(light, dust) / 24.0, 0.0, 1.0))) + (dither1(gl_FragCoord.xy) - 0.5) / 255.0;
}`.replace('void main() {', 'float dither1(vec2 q) { return fract(52.9829189 * fract(dot(q, vec2(0.06711056, 0.00583715)))); }\nvoid main() {');

/**
 * Gives the flat map a third dimension: light and dust are spread around the mid-plane with
 * different thickness, and dust absorbs what lies behind it. Edge-on galaxies show their dark lane this way.
 */
export const galaxyMarch = (sample: string): string => /* glsl */ `
${DITHER}
vec4 readMap(vec4 m) { m *= m; return m * m * 24.0; }
// Old stars in bulges and elliptical galaxies form a ball that thins out evenly in all directions (Hernquist's law).
vec3 starBall(vec3 p, float round, float bulge) {
	float a = mix(0.028 + 0.050 * bulge + 0.06 * saturate(bulge - 0.8), 0.17 + 0.03 * bulge, round);
	float x = length(p * vec3(1.0, mix(1.35, 1.12, round), 1.0)) / a;
	float density = 1.0 / ((x + 0.10) * pow(1.0 + x, 3.0)) / a;
	return vec3(1.0, 0.76, 0.51) * density * mix(bulge * mix(0.85, 2.6, saturate(bulge - 0.8)), 0.42, round) * smoothstep(1.06, 0.55, length(p));
}
vec4 marchGalaxy(vec3 ro, vec3 rd, float round, float bulge, int steps, float jitter, float dustAmount) {
	// Enclosing ellipsoid
	float flatness = mix(mix(2.6, 1.7, saturate(bulge - 0.8)), 1.30, round);
	vec3 k = vec3(1.0, flatness, 1.0) / 1.08;
	vec3 o = ro * k, d = rd * k;
	float a = dot(d, d), b = dot(o, d); vec3 q = o - d * (b / a); float h = 1.0 - dot(q, q);
	if (h < 0.0) return vec4(0.0);
	h = sqrt(h * a);
	float t0 = max((-b - h) / a, 0.0), t1 = (-b + h) / a;
	if (t1 <= t0) return vec4(0.0);
	// Most of the matter lies in a thin sheet, so most samples go there.
	float slab = 0.026, s0 = t0, s1 = t1;
	float ty0 = (-slab - ro.y) / rd.y, ty1 = (slab - ro.y) / rd.y;
	if (abs(rd.y) > 1e-4) { s0 = clamp(min(ty0, ty1), t0, t1); s1 = clamp(max(ty0, ty1), t0, t1); }
	else if (abs(ro.y) > slab) { s0 = s1 = t0; }
	vec3 sum = vec3(0.0), through = vec3(1.0);
	// Balls of stars need samples outside the disc as well.
	int inner = steps * 5 / 8, outer = steps - inner;
	for (int part = 0; part < 3; part++) {
		float from = part == 0 ? t0 : part == 1 ? s0 : s1, to = part == 0 ? s0 : part == 1 ? s1 : t1;
		int n = part == 1 ? inner : outer / 2;
		float dt = (to - from) / float(n);
		if (dt <= 1e-6) continue;
		for (int i = 0; i < n; i++) {
			vec3 p = ro + rd * (from + dt * (float(i) + jitter));
			float r = length(p.xz);
			vec4 m = readMap(${sample});
			float y = abs(p.y);
			// Young stars hug the plane, old ones reach further out of it.
			float blue = saturate((m.b - m.r) * 3.0 + 0.3), thick = mix(0.0085 + 0.007 * r, 0.0030 + 0.0025 * r, blue);
			float discLight = exp(-y / thick) / thick * 0.5;
			vec3 light = m.rgb * discLight + starBall(p, round, bulge);
			float dust = m.a * exp(-y / 0.0030) / 0.0030 * 0.5 * dustAmount;
			vec3 absorb = exp(-dust * vec3(0.52, 0.82, 1.22) * dt * 1.25);
			sum += through * light * dt;
			through *= absorb;
		}
	}
	return vec4(sum, 1.0 - luma(through));
}`;

export const GALAXY_VOLUME_FRAGMENT = /* glsl */ `
uniform sampler2D uMap; uniform sampler3D uNoise;
uniform float uRound, uBulge, uGain, uDustAmount, uFade, uLod, uJet, uClose;
uniform int uSteps;
varying vec3 vLocal;
varying vec3 vEye;
${NOISE}
// Lets matter above and below the plane wander, so it does not stand in straight columns.
vec2 stray(vec3 p) { return uClose <= 0.0 ? vec2(0.0) : uClose * (textureLod3(uNoise, vec3(p.x, p.y * 9.0, p.z) * 2.3).rb - 0.5) * 0.045; }
// Close to the disc the map runs out of detail; fine structure takes over.
vec4 detailed(vec3 p, vec4 m) {
	if (uClose <= 0.0) return m;
	vec4 n = textureLod3(uNoise, vec3(p.x, p.y * 0.6, p.z) * 3.1), f = textureLod3(uNoise, vec3(p.x, p.y, p.z) * 11.0);
	// The map holds fourth roots, so small changes go a long way.
	m.rgb *= 1.0 + uClose * ((n.r - 0.5) * 0.34 + (f.g - 0.55) * 0.34);
	m.a *= 1.0 + uClose * ((n.g - 0.55) * 0.42 + (f.g - 0.55) * 0.40);
	return max(m, 0.0);
}
${galaxyMarch('detailed(p, textureLod(uMap, (p.xz + stray(p)) / 2.2 + 0.5, uLod))')}
void main() {
	vec3 rd = normalize(vLocal - vEye);
	vec4 g = marchGalaxy(vEye, rd, uRound, uBulge, uSteps, dither(gl_FragCoord.xy), uDustAmount);
	if (uJet > 0.0) {
		// A jet of particles near the speed of light; only the side coming towards us is bright.
		vec3 axis = normalize(vec3(0.35, 0.9, 0.25)), n = cross(rd, axis); float gap = abs(dot(vEye, normalize(n)));
		float along = dot(cross(-vEye, rd), n) / max(dot(n, n), 1e-5);
		float reach = abs(along) / 0.42, width = 0.004 + 0.018 * abs(along);
		float knots = 0.6 + 0.8 * gnoise(vec3(along * 38.0, 2.0, 7.0));
		float jet = exp(-gap * gap / (width * width)) * smoothstep(1.0, 0.1, reach) * smoothstep(0.0, 0.03, abs(along)) * knots * (along > 0.0 ? 1.0 : 0.10);
		g.rgb += vec3(0.55, 0.70, 1.0) * max(jet, 0.0) * 0.85 * uJet;
	}
	gl_FragColor = vec4(g.rgb * uGain, g.a) * uFade;
}`;
