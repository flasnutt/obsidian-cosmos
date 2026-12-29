import { LIMITS } from '../StellarActivity';
import { DITHER, NOISE } from './noise';

export const STAR_VERTEX = /* glsl */ `
varying vec3 vObj, vWorld;
void main() { vObj = position; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

export const STAR_FRAGMENT = /* glsl */ `
varying vec3 vObj, vWorld;
uniform float uTime, uRadius, uActivity, uGain, uFade, uSeed;
uniform int uDetail;
uniform vec3 uTint;
uniform vec4 uSpots[${LIMITS.regions}]; // direction, signed size
uniform vec4 uFlares[${LIMITS.flares}]; // direction, light
uniform vec2 uFlareShape[${LIMITS.flares}]; // size, seed
uniform int uSpotCount, uFlareCount;
${NOISE}

// Convection cells whose centres wander, so granules merge, split and dissolve.
vec2 granules(vec3 p, float t) {
	vec3 i = floor(p), f = p - i;
	vec2 d = vec2(9.0);
	NEIGHBOURS {
		vec3 o = NEIGHBOUR, h = hash33(i + o);
		vec3 r = o + 0.5 + 0.42 * sin(t * (0.5 + h.yzx) + 6.2831 * h) - f;
		float l = dot(r, r);
		if (l < d.x) d = vec2(l, d.x); else if (l < d.y) d.y = l;
	}
	return sqrt(d);
}

void main() {
	vec3 p = normalize(vObj), up = normalize(vWorld), eye = normalize(cameraPosition - vWorld);
	float mu = max(dot(up, eye), 0.0);
	vec3 s = p + uSeed;
	float t = uTime;

	// Large, slow currents carry the finer patterns along.
	vec3 drift = noise3(s * 2.6 + t * 0.006);
	vec3 q = s + drift * 0.07 + 0.018 * noise3(s * 9.0 - t * 0.02);
	float broad = fbm(q * 2.4 + vec3(0.0, t * 0.008, 0.0), 5);
	// Plasma combed along magnetic field lines: warped twice, so it folds instead of forming cells
	vec3 comb = q + 0.055 * noise3(q * 6.0 + t * 0.014);
	comb += 0.020 * noise3(comb * 17.0 - t * 0.03);
	float threads1 = ridged(comb * 7.0 + t * 0.010, 5);
	float mottle = fbm(comb * 15.0 - t * 0.02, 5);
	float web = threads1;

	float pixel = length(fwidth(p));
	// Granules are small on a real star; they only appear once the camera is near enough to resolve them.
	float detail = 0.5;
	float near1 = smoothstep(0.016, 0.005, pixel);
	if (near1 > 0.0) {
		vec2 c = granules(comb * 58.0, t * 0.35);
		detail = mix(detail, 0.18 + 0.75 * smoothstep(0.0, 0.5, c.y - c.x) * (1.15 - 0.6 * c.x), near1);
	}
	if (uDetail > 0) {
		float near2 = smoothstep(0.0045, 0.0015, pixel);
		if (near2 > 0.0) {
			vec2 c = granules(comb * 170.0 + drift * 2.0, t * 0.6);
			detail = mix(detail, detail * 0.55 + 0.42 * smoothstep(0.0, 0.5, c.y - c.x), near2);
		}
	}
	if (uDetail > 1) detail += smoothstep(0.004, 0.001, pixel) * 0.22 * fbm(q * 420.0 + t * 0.15, 4);
	float heat = 0.40 + 0.34 * detail + 0.62 * broad + 0.55 * (threads1 - 0.32) + 0.42 * mottle;

	// Sunspots: dark umbra, a fringe of radial filaments, bright faculae around them
	float plage = 0.0;
	for (int i = 0; i < ${LIMITS.regions}; i++) {
		if (i >= uSpotCount) break;
		vec3 dir = uSpots[i].xyz; float size = uSpots[i].w;
		float angle = acos(clamp(dot(p, dir), -1.0, 1.0));
		if (angle > size * 6.0) continue;
		vec3 off = (p - dir) / size;
		float ragged = 0.42 * gnoise(off * 1.5 + dir * 40.0) + 0.16 * gnoise(off * 5.0 + dir * 70.0);
		// A region is a group: one leading spot and a few smaller followers.
		float d = angle / size;
		vec3 along = normalize(cross(vec3(0, 1, 0), dir));
		for (int k = 1; k < 4 + uZero; k++) {
			vec3 h = hash33(dir * 91.0 + float(k) * 7.0);
			vec3 follower = normalize(dir + size * (along * (1.0 + 1.3 * float(k) * (0.6 + 0.4 * h.x)) + vec3(0.0, (h.y - 0.5) * 1.6, 0.0)));
			d = min(d, acos(clamp(dot(p, follower), -1.0, 1.0)) / (size * (0.25 + 0.4 * h.z)));
		}
		d += ragged;
		float around = atan(dot(off, along), dot(off, cross(dir, along)));
		float threads = 0.5 + 0.5 * gnoise(vec3(around * 9.0, d * 2.0 - t * 0.03, dir.x * 50.0));
		float penumbra = smoothstep(1.05, 0.78, d), umbra = smoothstep(0.62, 0.42, d);
		heat = mix(heat, 0.34 + 0.30 * threads, penumbra * 0.92);
		heat = mix(heat, 0.10 + 0.05 * detail, umbra);
		plage += smoothstep(5.0, 1.2, d) * smoothstep(0.85, 1.2, d) * (0.35 + 0.8 * web);
	}
	heat += plage * 0.28 * uActivity;
	// Bright network between supergranules, stronger towards the limb
	heat += smoothstep(0.52, 0.85, web) * 0.30 * (0.6 + uActivity * 0.4) * (1.4 - mu);
	// Dark filaments: prominences seen from above
	float belts = exp(-pow((abs(p.y) - 0.42) * 3.4, 2.0));
	heat -= 0.34 * uActivity * belts * smoothstep(0.86, 0.97, 1.0 - abs(gnoise(q * 2.3 + 11.0))) * smoothstep(0.0, 0.3, gnoise(s * 1.9 - 5.0));

	// Cooler gas is redder as well as darker.
	vec3 deep = pow(uTint, vec3(1.7));
	vec3 cool = deep * vec3(0.80, 0.26, 0.10), warm = deep * vec3(1.0, 0.80, 0.62), hot = mix(uTint, vec3(1.0), 0.45);
	vec3 color = mix(cool * 0.14, warm, smoothstep(0.05, 1.05, heat));
	color = mix(color, hot * 1.9, smoothstep(0.95, 1.65, heat));

	// The limb shows higher, cooler layers.
	float limb = 1.0 - 0.62 * (1.0 - mu) - 0.22 * (1.0 - mu) * (1.0 - mu);
	color *= pow(vec3(max(limb, 0.02)), mix(vec3(0.75, 1.15, 1.7), vec3(1.0), 0.25));
	// Thin glowing chromosphere at the very edge
	color += uTint * vec3(1.0, 0.45, 0.28) * pow(1.0 - mu, 7.0) * (0.55 + 0.5 * web);

	for (int i = 0; i < ${LIMITS.flares}; i++) {
		if (i >= uFlareCount) break;
		vec3 dir = uFlares[i].xyz; float light = uFlares[i].w, size = uFlareShape[i].x, seed = uFlareShape[i].y;
		vec3 off = (p - dir) / size;
		float d = length(off);
		if (d > 7.0) continue;
		// Two ribbons along the feet of the magnetic arcade
		vec3 along = normalize(cross(dir, hash33(vec3(seed)) - 0.5)), across = cross(dir, along);
		float u = dot(off, along), v = dot(off, across) + 0.35 * gnoise(vec3(u * 1.3, seed, t * 0.1)) + 0.12 * gnoise(vec3(u * 5.0, seed, t * 0.3));
		float gap = 0.32 + 0.4 * (1.0 - exp(-light));
		float ribbon = exp(-pow((abs(v) - gap) / 0.11, 2.0)) * smoothstep(1.7, 0.7, abs(u + 0.3 * sign(v))) * (0.6 + 0.7 * gnoise(vec3(u * 7.0, v * 3.0, seed + t * 0.6)));
		float halo = exp(-d * d * 0.9) * 0.16 + exp(-d * 1.3) * 0.05;
		color += (mix(uTint, vec3(1.0), 0.75) * max(ribbon, 0.0) * 2.6 + uTint * halo * 2.4) * light;
	}
	gl_FragColor = vec4(color * uGain * uFade, 1.0);
}`;

/** The corona is marched through a shell; its threads follow directions away from the star. */
export const CORONA_FRAGMENT = /* glsl */ `
varying vec3 vObj, vWorld;
uniform float uTime, uRadius, uActivity, uGain, uFade, uSeed, uOuter;
uniform int uSteps;
uniform vec3 uTint;
uniform mat3 uToStar;
uniform sampler3D uNoise;
uniform vec4 uSpots[${LIMITS.regions}];
uniform int uSpotCount;
uniform vec4 uFlares[${LIMITS.flares}];
uniform int uFlareCount;
${NOISE}
${DITHER}
void main() {
	vec3 o = cameraPosition / uRadius, d = normalize(vWorld - cameraPosition);
	float b = dot(o, d); vec3 nearest = o - b * d; float closest2 = dot(nearest, nearest);
	float outer2 = uOuter * uOuter;
	if (closest2 >= outer2) discard;
	float half1 = sqrt(outer2 - closest2);
	float t0 = max(-b - half1, 0.0), t1 = -b + half1;
	if (closest2 < 1.0 && -b > 0.0) t1 = min(t1, -b - sqrt(1.0 - closest2));
	vec3 sum = vec3(0.0);
	float n = float(uSteps), jitter = dither(gl_FragCoord.xy);
	// Samples crowd around the point closest to the star, where the light comes from.
	float mid = clamp(-b, t0, t1);
	for (int i = 0; i < uSteps; i++) {
		float u = (float(i) + jitter) / n * 2.0 - 1.0;
		float reach = u < 0.0 ? mid - t0 : t1 - mid;
		float t = mid + sign(u) * u * u * reach, dt = 2.0 * abs(u) * reach * 2.0 / n;
		vec3 p = o + d * t; float r = length(p);
		if (r < 1.0 || r > uOuter) continue;
		vec3 dir = uToStar * (p / r);
		float h = r - 1.0;
		// Streamers widen outwards and sway; coordinates stretch along the radius.
		vec3 q = dir * 0.42 + uSeed * 0.13 + vec3(0.0, -uTime * 0.0006, 0.0) + h * 0.03;
		float rays = textureLod3(uNoise, q + 0.035 * (textureLod3(uNoise, q * 1.7 + uTime * 0.0004).rgb - 0.5)).g;
		float fine = textureLod3(uNoise, dir * 1.45 + vec3(h * 0.10 - uTime * 0.0012)).g;
		float wisps = textureLod3(uNoise, p * 0.55 - dir * uTime * 0.0035 + uSeed).r;
		float streamer = smoothstep(0.42, 0.86, rays * 0.72 + fine * 0.42);
		float equator = mix(0.55, 1.25, smoothstep(0.9, 0.2, abs(dir.y)));
		float lower = exp(-h * 11.0) * (0.35 + 1.1 * fine) * 0.50;
		float upper = pow(r, -5.6) * (0.015 + 0.42 * streamer * streamer) * equator * (0.55 + 0.9 * wisps) * smoothstep(uOuter, uOuter * 0.55, r);
		float belt = 0.0;
		for (int k = 0; k < ${LIMITS.regions}; k++) { if (k >= uSpotCount) break; float a = 1.0 - dot(dir, uSpots[k].xyz); belt += exp(-a * 34.0) * step(0.001, uSpots[k].w); }
		float flash = 0.0;
		for (int k = 0; k < ${LIMITS.flares}; k++) { if (k >= uFlareCount) break; flash += uFlares[k].w * exp(-(1.0 - dot(dir, uFlares[k].xyz)) * 60.0) * exp(-h * 9.0); }
		float loops = belt * exp(-h * 8.5) * smoothstep(0.35, 0.8, fine) * 0.9 * uActivity;
		vec3 rim = uTint * vec3(1.0, 0.42, 0.24) * exp(-h * 75.0) * (0.35 + 1.3 * fine) * 5.0;
		vec3 pale = mix(uTint, vec3(1.0), 0.25);
		sum += (uTint * lower * 0.85 + pale * (upper + loops) + rim + pale * flash * 2.5) * dt;
	}
	gl_FragColor = vec4(sum * uGain * uFade, 0.0);
}`;

/** Cheap stand-in used when expensive effects are off. */
export const GLOW_FRAGMENT = /* glsl */ `
varying vec3 vObj, vWorld;
uniform float uRadius, uGain, uFade, uOuter; uniform vec3 uTint;
void main() {
	vec3 o = cameraPosition / uRadius, d = normalize(vWorld - cameraPosition);
	float r = sqrt(max(dot(o, o) - pow(dot(o, d), 2.0), 1.0));
	gl_FragColor = vec4(uTint * (pow(r, -6.0) * 0.5 + exp(-(r - 1.0) * 14.0) * 0.5) * smoothstep(uOuter, uOuter * 0.5, r) * uGain * uFade, 0.0);
}`;

export const MAX_ARCADES = 24;

/** Magnetic threads: thin ribbons that follow field lines and always face the camera. */
export const THREAD_VERTEX = /* glsl */ `
attribute vec2 aStrip; // along 0..1, side -1..1
attribute vec4 aFrom; // foot direction, arcade slot
attribute vec4 aTo; // foot direction, height
attribute vec4 aLook; // seed, brightness, width, kind (0 arch, 1 curtain, 2 hot loop)
uniform vec4 uArcades[${MAX_ARCADES}]; // light, growth, eruption, flow
uniform float uTime, uRadius, uPixel;
varying vec2 vStrip; varying vec4 vLook; varying float vLight, vHeight;
${NOISE}
vec3 fieldLine(float t, vec4 arcade) {
	float seed = aLook.x, bend = sin(PI * t);
	vec3 base = normalize(mix(aFrom.xyz, aTo.xyz, t));
	float profile = aLook.w > 0.5 && aLook.w < 1.5 ? pow(bend, 0.45) : pow(bend, 0.85);
	float sway = uTime * 0.10 + seed * 6.0;
	vec3 side = normalize(cross(aFrom.xyz - aTo.xyz + 1e-4, base));
	vec3 wander = side * (0.030 * sin(t * 4.0 + sway * 0.3 + aFrom.w) + 0.008 * sin(t * 11.0 - sway * 1.7)) * bend;
	wander += (hash33(vec3(floor(seed * 71.0))) - 0.5) * 0.016 * bend * sin(t * 7.0 + sway * 0.8);
	float lift = arcade.z * (0.25 + arcade.z * 1.8);
	float height = aTo.w * arcade.y * profile * (1.0 + 0.05 * sin(sway * 0.9 + t * 4.0)) + lift * bend;
	vec3 twisted = base + wander * (aTo.w * 3.0 + 0.2) + side * lift * 0.25 * sin(t * 9.0 + seed * 9.0) * bend;
	return twisted * (1.0 + height) * 1.0005;
}
void main() {
	vec4 arcade = uArcades[int(aFrom.w + 0.5)];
	vStrip = aStrip; vLook = aLook;
	float t = clamp(aStrip.x, 0.003, 0.997), e = 0.012;
	vec3 here = fieldLine(t, arcade), ahead = fieldLine(min(t + e, 1.0), arcade), behind = fieldLine(max(t - e, 0.0), arcade);
	vHeight = length(here) - 1.0;
	vec3 w = (modelMatrix * vec4(here, 1.0)).xyz, along = (modelMatrix * vec4(ahead - behind, 0.0)).xyz;
	vec3 toEye = cameraPosition - w;
	vec3 side = normalize(cross(along, toEye) + 1e-6);
	float distance = length(toEye), onePixel = distance * uPixel;
	float width = aLook.z * uRadius * (0.55 + 0.75 * sin(PI * t));
	// Threads thinner than a pixel become fainter instead of flickering.
	float shown = max(width, onePixel);
	vLight = arcade.x * aLook.y * width / shown;
	if (arcade.x <= 0.0005) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
	gl_Position = projectionMatrix * viewMatrix * vec4(w + side * aStrip.y * shown, 1.0);
}`;

export const THREAD_FRAGMENT = /* glsl */ `
uniform vec3 uTint; uniform float uTime, uGain, uFade;
varying vec2 vStrip; varying vec4 vLook; varying float vLight, vHeight;
${NOISE}
void main() {
	float across = exp(-vStrip.y * vStrip.y * 4.5) * smoothstep(1.0, 0.75, abs(vStrip.y));
	float seed = vLook.x * 100.0, t = vStrip.x;
	// Plasma drains towards both feet in clumps.
	float fall = abs(t - 0.5) * 2.0;
	float clumps = 0.5 + 0.5 * gnoise(vec3(fall * 5.0 - uTime * 0.11, seed, 0.0));
	clumps *= 0.65 + 0.7 * (0.5 + 0.5 * gnoise(vec3(fall * 19.0 - uTime * 0.23, seed, 5.0)));
	bool hot = vLook.w > 1.5;
	float body = hot ? 0.55 + 0.5 * clumps : 0.25 + pow(clumps, 1.3) * 2.2;
	float feet = hot ? 1.0 : smoothstep(0.0, 0.03, t) * smoothstep(1.0, 0.97, t);
	vec3 dense = uTint * vec3(1.0, 0.27, 0.09), pale = mix(uTint, vec3(1.0), 0.2);
	vec3 color = hot ? mix(uTint, pale, 0.6) : mix(dense, mix(dense, pale, 0.35), pow(across, 3.0) * clumps);
	gl_FragColor = vec4(color * across * body * feet * vLight * uGain * uFade, 0.0);
}`;

/** An ejection has three parts: a bright leading front, a dark cavity and a dense core. */
export const EJECTION_FRAGMENT = /* glsl */ `
varying vec3 vObj, vWorld;
uniform vec3 uCentre, uDir, uTint; uniform float uSize, uLight, uGain, uFade, uSeed, uAge, uRadius;
uniform int uSteps; uniform sampler3D uNoise;
${NOISE}
${DITHER}
void main() {
	vec3 o = (cameraPosition - uCentre) / uSize, d = normalize(vWorld - cameraPosition);
	float b = dot(o, d), h = b * b - dot(o, o) + 1.0;
	if (h <= 0.0) discard;
	h = sqrt(h);
	float t0 = max(-b - h, 0.0), t1 = -b + h, dt = (t1 - t0) / float(uSteps);
	float jitter = dither(gl_FragCoord.xy);
	vec3 sum = vec3(0.0);
	for (int i = 0; i < uSteps; i++) {
		vec3 p = o + d * (t0 + dt * (float(i) + jitter));
		vec3 world = uCentre + p * uSize;
		if (length(world) < uRadius) break;
		float axis = dot(p, uDir), r = length(p);
		vec3 q = p * 0.34 + uSeed;
		vec3 curl = textureLod3(uNoise, q * 0.8 + uAge * 0.002).rbg - 0.5;
		vec4 n = textureLod3(uNoise, q + curl * 0.16 - uDir * uAge * 0.0025), f = textureLod3(uNoise, q * 2.9 + curl * 0.3);
		float warped = r + (n.r - 0.5) * 0.55;
		float front = exp(-pow((warped - 0.74) / 0.085, 2.0)) * smoothstep(-0.55, 0.45, axis);
		float strands = smoothstep(0.36, 0.86, n.g * 0.62 + f.g * 0.45);
		float core = exp(-pow(length(p - uDir * -0.12 + curl * 0.45) / 0.30, 2.0)) * strands * 1.9;
		float legs = exp(-pow((length(p - uDir * axis) - 0.38 - 0.18 * axis) / 0.10, 2.0)) * smoothstep(0.25, -0.75, axis) * strands * 0.8;
		float edge = smoothstep(1.0, 0.86, r);
		vec3 pale = uTint * vec3(1.0, 0.86, 0.72), dense = uTint * vec3(1.0, 0.36, 0.14);
		sum += (pale * (front * (0.12 + 1.35 * strands * f.g) + legs) + dense * core) * edge * dt;
	}
	gl_FragColor = vec4(sum * uLight * uGain * uFade, 0.0);
}`;
