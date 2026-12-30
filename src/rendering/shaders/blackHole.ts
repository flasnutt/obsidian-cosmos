import { DITHER, NOISE } from './noise';

export const MAX_COMPANIONS = 10;

/**
 * Follows light backwards from the eye through the curved space around a black hole that does not
 * rotate. Lengths are in Schwarzschild radii, so the horizon is at 1, light can circle at 1.5 and
 * matter can orbit safely down to 3. Nothing here is painted on: the shadow, the thin photon ring
 * and the far side of the disc arching over the top all follow from the bent rays.
 */
export const BLACK_HOLE_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() { vec4 v = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0); vDir = transpose(mat3(viewMatrix)) * (v.xyz / v.w); gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const BLACK_HOLE_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform samplerCube uSky; uniform sampler3D uNoise;
uniform float uTime, uSkyGain, uStars, uHeat, uGain, uPixel;
uniform int uSteps, uBodyCount;
uniform vec4 uBodies[${MAX_COMPANIONS}]; uniform vec3 uTints[${MAX_COMPANIONS}];
${NOISE}
${DITHER}
const float INNER = 3.0, OUTER = 15.0;

vec3 heatColor(float t) {
	// Black body between 1000 K and 40000 K, brightness left out
	t = clamp(t, 1000.0, 40000.0) / 100.0;
	float r = t <= 66.0 ? 1.0 : 1.292936 * pow(t - 60.0, -0.1332047);
	float g = t <= 66.0 ? 0.3900816 * log(t) - 0.6318414 : 1.1298909 * pow(t - 60.0, -0.0755148);
	float b = t >= 66.0 ? 1.0 : t <= 19.0 ? 0.0 : 0.5432068 * log(t - 10.0) - 1.1962541;
	return pow(clamp(vec3(r, g, b), 0.0, 1.0), vec3(2.2));
}

// Turbulence sheared by the orbit: inner parts lap the outer ones. Two copies take turns, so it never winds up.
float streaks(float r, float angle, float time) {
	float orbit = sqrt(0.5 / (r * r * r)), sum = 0.0;
	const float SPAN = 90.0;
	for (int i = 0; i < 2; i++) {
		float t = fract(time / SPAN + 0.5 * float(i)), w = 1.0 - abs(t * 2.0 - 1.0), a = angle - orbit * t * SPAN;
		vec2 c = vec2(cos(a), sin(a));
		vec3 q = vec3(c * (0.20 + 0.025 * r), r * 0.42 + float(i) * 0.37);
		vec4 n = textureLod3(uNoise, q), f = textureLod3(uNoise, vec3(c * (0.55 + 0.06 * r), r * 1.55 + float(i) * 0.61));
		vec4 g = textureLod3(uNoise, vec3(c * 1.6, r * 4.7));
		sum += w * (n.r * 0.55 + f.g * 0.45 + (g.r - 0.5) * 0.35);
	}
	return sum;
}

// Colour and opacity of the disc where a ray crosses it
vec4 disc(vec3 p, vec3 ray) {
	float r = length(p.xz);
	if (r < INNER * 0.86 || r > OUTER) return vec4(0.0);
	float n = streaks(r, atan(p.z, p.x), uTime);
	float inside = smoothstep(INNER * 0.88, INNER * 1.12, r), outside = smoothstep(OUTER, OUTER * 0.42, r);
	float matter = inside * outside * smoothstep(0.26, 0.78, n + 0.22 * outside);
	// Standard thin disc: hottest just outside the last stable orbit
	float x = max(1.0 - sqrt(INNER * 0.86 / r), 0.0);
	float profile = pow(INNER / r, 0.75) * pow(x, 0.25) * 1.55;
	// Matter moves at up to half the speed of light. Approaching it looks brighter and bluer, receding dimmer and redder.
	float speed = sqrt(0.5 / max(r - 1.0, 0.5));
	vec3 along = normalize(vec3(-p.z, 0.0, p.x));
	float shift = sqrt(max(1.0 - 1.5 / r, 0.02)) / (1.0 + speed * dot(along, ray));
	float heat = profile * shift;
	vec3 color = heatColor(uHeat * heat) * pow(heat, 3.4) * (0.35 + 1.5 * n * n);
	return vec4(color * matter * 2.7, matter * 0.93);
}

vec3 starField(vec3 d) {
	vec3 sum = vec3(0.0);
	// Lensing squeezes the sky; the footprint of a pixel follows from how fast the direction changes.
	float footprint = clamp(length(fwidth(d)) * 0.45, uPixel * 0.6, 0.02);
	for (int k = 0; k < 3 + uZero; k++) {
		float cells = 26.0 * pow(2.1, float(k));
		vec3 g = d * cells, cell = floor(g);
		vec3 h = hash33(cell + float(k) * 71.0);
		vec3 at = normalize(cell + 0.2 + 0.6 * h);
		float gap = length(d - at), magnitude = pow(hash13(cell + 9.0 + float(k)), 34.0);
		float size = max(footprint, uPixel * 0.72);
		float light = exp(-gap * gap / (size * size)) * magnitude * (uPixel * uPixel * 1.5) / (size * size);
		sum += mix(vec3(1.0, 0.72, 0.48), vec3(0.62, 0.76, 1.0), h.x) * light * (k == 0 ? 3.0 : 1.5);
	}
	return sum * uStars;
}

void main() {
	vec3 pos = cameraPosition, ray = normalize(vDir);
	vec3 sum = vec3(0.0); float through = 1.0;
	// Skip the nearly flat space far away in one stride.
	float b = dot(pos, ray), start = -b - 26.0;
	if (length(pos) > 40.0 && start > 0.0) pos += ray * start;
	float momentum = dot(cross(pos, ray), cross(pos, ray));
	bool lost = false;
	float jitter = dither(gl_FragCoord.xy);
	for (int i = 0; i < uSteps; i++) {
		float r2 = dot(pos, pos), r = sqrt(r2);
		if (r < 1.0) { lost = true; break; }
		if (r > 46.0 && dot(pos, ray) > 0.0) break;
		float dt = clamp((r - 0.92) * 0.115, 0.018, 2.4);
		dt = min(dt, max(abs(pos.y) * 0.8, 0.10 + 0.012 * r));
		if (i == 0) dt *= jitter;
		vec3 before = pos;
		ray -= 1.5 * momentum * pos / (r2 * r2 * r) * dt;
		pos += ray * dt;
		if (before.y * pos.y < 0.0) {
			vec3 hit = mix(before, pos, before.y / (before.y - pos.y));
			vec4 d = disc(hit, normalize(ray));
			// Seen at a grazing angle the thin disc hides more.
			float cover = 1.0 - pow(1.0 - d.a, 0.55 / max(abs(normalize(ray).y), 0.12));
			sum += through * d.rgb * (cover / max(d.a, 0.001)) * step(0.0001, d.a);
			through *= 1.0 - cover;
		}
		// Thin hot gas above the disc gives it a soft edge.
		float ring = length(pos.xz);
		if (ring > 2.4 && ring < OUTER) {
			float high = 0.035 * ring + 0.03, haze = exp(-abs(pos.y) / high) * smoothstep(2.4, 3.6, ring) * smoothstep(OUTER, 5.0, ring);
			sum += through * heatColor(uHeat * 0.75) * haze * dt * 0.085;
		}
		if (r > 15.0) for (int k = 0; k < ${MAX_COMPANIONS}; k++) {
			if (k >= uBodyCount) break;
			vec3 off = uBodies[k].xyz - before; float t = clamp(dot(off, ray) / dot(ray, ray), 0.0, dt);
			float gap = length(off - ray * t), size = uBodies[k].w;
			if (gap < size) {
				float limb = sqrt(1.0 - gap * gap / (size * size));
				sum += through * mix(uTints[k], vec3(1.0), 0.35 * limb) * (0.9 + 2.2 * limb); through = 0.0;
			} else sum += through * uTints[k] * 0.010 * dt * size / (0.02 + gap * gap) * smoothstep(size * 9.0, size, gap);
		}
		if (through < 0.01) break;
	}
	if (!lost && through > 0.01) {
		vec3 d = normalize(ray);
		sum += through * (textureLod(uSky, vec3(-d.x, d.yz), 0.0).rgb * uSkyGain + starField(d));
	}
	gl_FragColor = vec4(sum * uGain, 1.0);
}`;
