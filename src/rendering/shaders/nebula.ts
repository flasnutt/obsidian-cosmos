import { DITHER, NOISE } from './noise';

export const NEBULA_VERTEX = /* glsl */ `
varying vec3 vLocal, vEye;
uniform mat4 uInverse;
void main() { vLocal = position; vEye = (uInverse * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

/**
 * Five kinds of nebula in one marcher. Gas emits or scatters light, dust absorbs it and
 * reddens what shines through. All light comes from stars inside the cloud, so the side
 * facing them is bright and dense clumps throw shadows into the gas behind.
 */
export const NEBULA_FRAGMENT = /* glsl */ `
varying vec3 vLocal, vEye;
uniform sampler3D uNoise;
uniform int uKind; // 0 emission, 1 reflection, 2 dark, 3 planetary, 4 supernova remnant
uniform int uSteps, uDetail;
uniform float uTime, uDensity, uGain, uDust, uSaturation, uFade;
uniform vec3 uSeed, uShape, uTintA, uTintB, uStar;
${NOISE}
${DITHER}

struct Gas { float glow; float dust; float mixA; };

vec4 tex(vec3 p) { return textureLod3(uNoise, p); }
vec3 drift(vec3 p) { return (tex(p * 0.11 + uSeed + uTime * vec3(0.00022, 0.00013, -0.00017)).rbg - 0.5); }

Gas sampleGas(vec3 p, bool coarse) {
	Gas g = Gas(0.0, 0.0, 0.5);
	float r = length(p);
	if (r > 1.0) return g;
	vec3 w = p + drift(p) * 0.62 + (tex(p * 0.36 - uSeed.yzx + uTime * 0.0002).brg - 0.5) * 0.20;
	vec4 big = tex(w * 0.19 + uSeed), mid = tex(w * 0.47 + uSeed.zxy);
	vec4 fine = coarse ? vec4(0.5) : tex(w * 1.25 - uSeed + uTime * 0.0003);
	vec4 tiny = coarse || uDetail < 2 ? vec4(0.5) : tex(w * 3.3 + uSeed.yxz);
	float edge = smoothstep(0.92, 0.25, r + (big.r - 0.5) * 1.1 + (mid.r - 0.5) * 0.5);

	if (uKind <= 1) {
		// A cloud eaten hollow by its young stars: thin inside, walls and pillars outside
		float body = big.r * 0.95 + mid.r * 0.42 + (fine.r - 0.5) * 0.42 + (tiny.g - 0.5) * 0.20;
		float hollow = smoothstep(0.62, 0.05, length((w - uStar) * uShape));
		float field = body - 0.61 - hollow * 0.24;
		float wisps = uKind == 1 ? pow(mid.g * 0.55 + fine.g * 0.5, 2.6) : pow(mid.g * 0.5 + fine.g * 0.55, 1.7);
		float gas = smoothstep(-0.05, 0.15, field) * edge;
		g.glow = gas * (0.10 + 6.0 * wisps * wisps * wisps) + 0.05 * hollow * edge;
		float lanes = smoothstep(0.60, 0.76, big.g * 0.50 + mid.g * 0.45 + (fine.g - 0.5) * 0.36 + (tiny.g - 0.5) * 0.18);
		g.dust = lanes * smoothstep(0.0, 0.30, field + 0.14) * edge * (uKind == 0 ? 11.0 : 4.5);
		g.mixA = saturate(length(w - uStar) * 1.25 + (mid.r - 0.5) * 1.2);
	} else if (uKind == 2) {
		float body = big.r + mid.r * 0.5 + (fine.r - 0.5) * 0.30 + (tiny.g - 0.5) * 0.12 - r * 0.55 + 0.1;
		g.dust = smoothstep(0.56, 0.92, body) * edge * 13.0;
		g.glow = smoothstep(0.48, 0.66, body) * smoothstep(0.9, 0.62, body) * edge * 0.42;
		g.mixA = mid.r;
	} else if (uKind == 3) {
		// Shells thrown off by a dying star, pinched at the waist by its rotation
		float axis = abs(p.y) / max(r, 1e-3);
		float lobes = 1.0 + uShape.x * pow(axis, 1.6) - uShape.y * exp(-axis * axis * 14.0);
		vec3 dir = p / max(r, 1e-3);
		// Knots and streaks point away from the dying star.
		float rays = pow(tex(dir * 0.9 + uSeed + r * 0.05).g, 1.5) * 1.1 + pow(tex(dir * 2.7 - uSeed + r * 0.09).g, 2.0) * 0.8;
		float s = r / (0.42 * lobes) + (mid.r - 0.5) * 0.24 + (big.r - 0.5) * 0.16 + (rays - 0.7) * 0.16;
		float inner = exp(-pow((s - 1.0) / 0.085, 2.0)) + 0.45 * exp(-pow((s - 0.78) / 0.05, 2.0)) * fine.g;
		float fill = smoothstep(1.0, 0.1, s) * 0.05 * (0.4 + mid.r);
		float outer = exp(-pow((s - 1.45) / 0.26, 2.0)) * 0.15 * rays * rays;
		float halo = smoothstep(1.0, 0.45, r) * pow(rays, 3.0) * 0.035;
		float web = 0.07 + 1.9 * pow(saturate(fine.g * 0.65 + tiny.g * 0.4 - 0.12), 2.2) * rays;
		g.glow = (inner * web * 1.9 + fill + outer + halo) * smoothstep(1.0, 0.8, r) * 1.1;
		g.dust = inner * smoothstep(0.50, 0.72, fine.g) * 2.2;
		g.mixA = saturate((s - 0.84) * 2.6 + (rays - 0.7) * 0.5);
	} else {
		// A shock wave: a thin crumpled shell that breaks into filaments
		float s = r + (big.r - 0.5) * 0.52 + (mid.r - 0.5) * 0.16;
		float shell = exp(-pow((s - 0.70) / 0.05, 2.0)) + 0.35 * exp(-pow((s - 0.52) / 0.05, 2.0));
		float threads = pow(saturate((mid.g * 0.40 + fine.g * 0.55 + (tiny.g - 0.5) * 0.55) * 4.4 - 2.75), 1.5) * 2.0;
		g.glow = (shell * threads * 1.5 + smoothstep(0.78, 0.2, s) * 0.012 * (0.6 + mid.r)) * smoothstep(1.0, 0.9, r);
		g.dust = shell * threads * 0.22;
		g.mixA = saturate((mid.b - 0.36) * 2.6 + (fine.r - 0.5) * 0.7);
	}
	g.glow *= uDensity; g.dust *= uDensity * uDust;
	return g;
}

void main() {
	vec3 d = normalize(vLocal - vEye);
	float b = dot(vEye, d); vec3 nearest = vEye - b * d; float h = 1.0 - dot(nearest, nearest);
	if (h <= 0.0) discard;
	h = sqrt(h);
	float t0 = max(-b - h, 0.0), t1 = -b + h;
	if (t1 <= t0) discard;
	float dt = (t1 - t0) / float(uSteps), t = t0 + dt * dither(gl_FragCoord.xy);
	vec3 sum = vec3(0.0), through = vec3(1.0);
	const vec3 REDDEN = vec3(0.62, 0.92, 1.30);
	for (int i = 0; i < uSteps; i++, t += dt) {
		vec3 p = vEye + d * t;
		Gas g = sampleGas(p, false);
		if (g.glow + g.dust > 0.002) {
			vec3 toStar = uStar - p; float far = length(toStar);
			vec3 lit = vec3(1.0);
			if (uDetail > 0 && uKind < 3) {
				// Two samples towards the star are enough to tell lit walls from shadowed ones.
				vec3 s = toStar / max(far, 1e-3) * min(far, 0.22);
				float block = sampleGas(p + s * 0.35, true).dust + sampleGas(p + s, true).dust;
				lit = exp(-block * 0.16 * REDDEN);
			}
			float falloff = uKind >= 3 ? 1.0 : 1.0 / (0.16 + far * far * 3.2);
			vec3 color = mix(uTintB, uTintA, g.mixA);
			vec3 light = color * g.glow * falloff * lit;
			// Dust close to a star scatters some of its light.
			light += uTintB * g.dust * falloff * lit * (uKind == 1 ? 0.10 : uKind == 0 ? 0.022 : 0.004);
			sum += through * light * dt;
			through *= exp(-(g.dust * 1.5 + g.glow * 0.10) * REDDEN * dt);
			if (through.g < 0.015) break;
		}
	}
	sum = mix(vec3(luma(sum)), sum, uSaturation) * uGain;
	gl_FragColor = vec4(sum, 1.0 - luma(through)) * uFade;
}`;
