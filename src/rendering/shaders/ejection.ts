import { NOISE } from './noise';

/**
 * A mass ejection is a rope of twisted magnetic field, thrown outwards while both ends stay
 * rooted in the star. Every ribbon follows one field line of that rope, so the cloud has a
 * front, an empty cavity and two legs, and looks different from every side.
 */
export const EJECTION_VERTEX = /* glsl */ `
attribute vec2 aStrip; // along 0..1, side -1..1
attribute vec4 aLine; // angle around the rope, distance from its axis, twist, seed
attribute vec3 aLook; // brightness, width, kind (0 sheet, 1 fine thread, 2 dense core)
uniform vec3 uDir, uSide, uSunPos;
uniform float uHeight, uSpread, uRadius, uPixel, uAge, uSeed;
varying vec2 vStrip; varying vec3 vLook; varying float vLight, vSeed, vTop;
${NOISE}
// Axis of the rope: steep legs, then a broad front
vec3 ropeAxis(float u) {
	float a = abs(u), r = mix(1.0, uHeight, 1.0 - pow(a, 2.7));
	float angle = sign(u) * uSpread * pow(a, 0.8) * (1.0 - 0.45 * smoothstep(0.55, 1.0, a));
	return r * (uDir * cos(angle) + uSide * sin(angle));
}
vec3 fieldLine(float t) {
	float u = t * 2.0 - 1.0;
	vec3 axis = ropeAxis(u), along = normalize(ropeAxis(u + 0.01) - ropeAxis(u - 0.01));
	vec3 across = cross(uDir, uSide), out1 = cross(across, along);
	float rise = length(axis) - 1.0;
	// The rope swells as it rises and stays narrow at its feet.
	float thick = 0.025 + 0.30 * rise * (1.0 - 0.25 * abs(u));
	float phase = aLine.x + aLine.z * u * 6.2831853 + uAge * 0.012;
	vec3 ring = -out1 * cos(phase) + across * sin(phase) * 1.2;
	// Plasma piles up in front of the rope and is drawn out behind it.
	vec3 p = axis + ring * thick * aLine.y;
	vec3 q = p * 1.5 + uSeed;
	vec3 ragged = vec3(gnoise(q), gnoise(q + 17.0), gnoise(q - 29.0)) + 0.16 * vec3(gnoise(q * 3.1), gnoise(q * 3.1 + 11.0), gnoise(q * 3.1 - 7.0));
	return p + ragged * thick * (0.34 + 0.008 * uAge) * smoothstep(0.0, 0.25, rise);
}
void main() {
	vStrip = aStrip; vLook = aLook; vSeed = aLine.w;
	float t = clamp(aStrip.x, 0.004, 0.996);
	vec3 here = fieldLine(t), ahead = fieldLine(min(t + 0.012, 1.0)), behind = fieldLine(max(t - 0.012, 0.0));
	float r = length(here);
	vTop = saturate((r - 1.0) / max(uHeight - 1.0, 0.01));
	vec3 w = uSunPos + here * uRadius, toEye = cameraPosition - w;
	vec3 turned = cross(normalize(ahead - behind), normalize(toEye));
	vec3 side = normalize(turned + 1e-6);
	float onePixel = length(toEye) * uPixel;
	float width = aLook.y * uRadius * (0.12 + (r - 1.0));
	float shown = max(width, onePixel);
	// A sheet seen edge-on is brighter than one seen face-on, as in a real thin shell of gas.
	vec3 outward = normalize(here - ropeAxis(t * 2.0 - 1.0));
	float edge = 1.0 - abs(dot(outward, normalize(toEye)));
	// A ribbon pointing at the camera has no useful side and would show as a spike.
	// Matter is swept up in front; the side facing the star is thin.
	float front = mix(0.16, 1.0, smoothstep(-0.7, 0.75, dot(outward, normalize(here))));
	vLight = aLook.x * (width / shown) * (aLook.z > 1.5 ? 1.0 : front) * smoothstep(0.12, aLook.z < 0.5 ? 0.65 : 0.3, length(turned)) * (aLook.z > 1.5 ? 1.0 : 0.16 + 1.5 * edge * edge);
	gl_Position = projectionMatrix * viewMatrix * vec4(w + side * aStrip.y * shown, 1.0);
}`;

export const EJECTION_FRAGMENT = /* glsl */ `
uniform vec3 uTint; uniform float uLight, uFade, uAge, uFray;
varying vec2 vStrip; varying vec3 vLook; varying float vLight, vSeed, vTop;
${NOISE}
void main() {
	float across = exp(-vStrip.y * vStrip.y * 4.0) * smoothstep(1.0, 0.6, abs(vStrip.y));
	float t = vStrip.x, seed = vSeed * 100.0;
	// Fine streaks along the field; as the cloud ages they fray and leave gaps.
	float streak = 0.5 + 0.5 * gnoise(vec3(t * 9.0 - uAge * 0.02, seed, vStrip.y * 0.8));
	float fine = 0.5 + 0.5 * gnoise(vec3(t * 34.0 - uAge * 0.05, seed + 5.0, vStrip.y * 1.6));
	float matter = smoothstep(uFray, uFray + 0.55, streak * 0.7 + fine * 0.3);
	bool core = vLook.z > 1.5;
	float place = core ? smoothstep(0.02, 0.3, vTop) * smoothstep(1.0, 0.5, vTop) : mix(0.42, 1.0, vTop);
	float feet = smoothstep(0.0, 0.06, t) * smoothstep(1.0, 0.94, t);
	// The corona scatters white starlight; only the cool core glows in its own colour.
	vec3 color = core ? uTint * vec3(1.0, 0.34, 0.14) : mix(uTint, vec3(1.0), 0.30) * vec3(1.0, 0.93, 0.86);
	gl_FragColor = vec4(color * across * matter * place * feet * vLight * uLight * uFade, 0.0);
}`;
