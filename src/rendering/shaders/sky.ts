import { NOISE } from './noise';

/** The band of the home galaxy across the sky, painted once into a cube map. */
export const SKY_BAKE_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform vec3 uSeed;
uniform vec3 uAxis;
uniform vec3 uCore;
uniform float uBand;
uniform float uDust;
uniform float uGas;
#define LOOPED_NOISE
${NOISE}
void main() {
	vec3 d = normalize(vDir);
	vec3 q = d + 0.07 * noise3(d * 2.3 + uSeed);
	float lat = dot(q, uAxis);
	float toCore = dot(normalize(d - uAxis * dot(d, uAxis)), uCore) * 0.5 + 0.5;
	float width = mix(0.10, 0.23, pow(toCore, 3.0));
	float band = exp(-lat * lat / (width * width));
	float clumps = fbm(d * 3.2 + uSeed, 7);
	float light = band * (0.35 + 1.3 * pow(toCore, 2.5)) * (0.75 + 0.9 * clumps);
	light += 0.75 * exp(-pow(length(d - uCore) / 0.30, 2.0));
	vec3 color = mix(vec3(0.52, 0.62, 0.86), vec3(1.0, 0.83, 0.62), saturate(pow(toCore, 2.0) * 0.9 + clumps * 0.3)) * max(light, 0.0);

	// Dust hugs the mid-plane and branches into filaments.
	float lane = exp(-pow((lat + 0.02 * clumps) / (width * 0.5), 2.0));
	vec3 w = d + 0.12 * noise3(d * 4.0 + uSeed.zxy);
	float filaments = ridged(w * 3.4 + uSeed.yzx, 8);
	float dust = lane * smoothstep(0.30, 0.86, filaments + 0.45 * fbm(w * 2.1 - uSeed, 6)) * 2.6 * uDust;
	color *= exp(-dust * vec3(0.75, 1.0, 1.35));

	// Faint glowing gas in a few places along the band
	float gas = band * smoothstep(0.16, 0.55, fbm(w * 2.7 + uSeed * 1.3, 8)) * uGas;
	color += gas * exp(-dust * 0.6) * mix(vec3(0.42, 0.13, 0.15), vec3(0.12, 0.20, 0.32), smoothstep(-0.2, 0.3, gnoise(d * 2.0 + uSeed))) * 0.55;
	float grain = pow(hash13(d * 900.0), 14.0) * band * 0.9;
	gl_FragColor = vec4((color * (0.9 + grain) * 0.13 + vec3(0.00035, 0.0004, 0.0006)) * uBand, 1.0);
}`;
