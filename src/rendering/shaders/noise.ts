/** GLSL noise shared by every shader. Integer hashing keeps results identical across GPUs. */
export const NOISE = /* glsl */ `
#define PI 3.14159265359
// Always 0, but the compiler cannot know that. Without it Direct3D unrolls every loop
// below at every call, and compiling a single planet takes many seconds.
uniform int uZero;
#define NEIGHBOURS for (int cellIndex = 0; cellIndex < 27 + uZero; cellIndex++)
#define NEIGHBOUR (vec3(cellIndex % 3, (cellIndex / 3) % 3, cellIndex / 9) - 1.0)
#define saturate(x) clamp(x, 0.0, 1.0)
#define textureLod3(map, at) textureLod(map, at, 0.0)

uvec3 pcg3d(uvec3 v) {
	v = v * 1664525u + 1013904223u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	v ^= v >> 16u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	return v;
}
vec3 hash33(vec3 p) { return vec3(pcg3d(uvec3(ivec3(floor(p)) + 32768))) * (1.0 / 4294967295.0); }
float hash13(vec3 p) { return hash33(p).x; }
float hash11(float p) { return hash33(vec3(p, 7.0, 13.0)).x; }

// Gradient noise, about -1..1
#ifdef LOOPED_NOISE
// Slightly slower to run but far quicker to compile; used by shaders that paint a texture once.
float gnoise(vec3 p) {
	vec3 i = floor(p), f = p - i;
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float n = 0.0;
	for (int k = 0; k < 8 + uZero; k++) {
		vec3 o = vec3(k & 1, (k >> 1) & 1, k >> 2);
		vec3 w = mix(1.0 - u, u, o);
		n += w.x * w.y * w.z * dot(hash33(i + o) * 2.0 - 1.0, f - o);
	}
	return n * 1.25;
}
#else
float gnoise(vec3 p) {
	vec3 i = floor(p), f = p - i;
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	#define G(o) dot(hash33(i + o) * 2.0 - 1.0, f - o)
	float n = mix(
		mix(mix(G(vec3(0,0,0)), G(vec3(1,0,0)), u.x), mix(G(vec3(0,1,0)), G(vec3(1,1,0)), u.x), u.y),
		mix(mix(G(vec3(0,0,1)), G(vec3(1,0,1)), u.x), mix(G(vec3(0,1,1)), G(vec3(1,1,1)), u.x), u.y), u.z);
	#undef G
	return n * 1.25;
}
#endif

const mat3 TURN = mat3(0.00, 0.80, 0.60, -0.80, 0.36, -0.48, -0.60, -0.48, 0.64);

float fbm(vec3 p, int octaves) {
	float sum = 0.0, amp = 0.5;
	for (int i = 0; i < octaves + uZero; i++) { sum += amp * gnoise(p); p = TURN * p * 2.03; amp *= 0.5; }
	return sum;
}
float ridged(vec3 p, int octaves) {
	float sum = 0.0, amp = 0.5, weight = 1.0;
	for (int i = 0; i < octaves + uZero; i++) {
		float n = 1.0 - abs(gnoise(p)); n *= n * weight;
		weight = saturate(n * 1.6);
		sum += amp * n; p = TURN * p * 2.07; amp *= 0.5;
	}
	return sum;
}
vec3 noise3(vec3 p) { return vec3(gnoise(p), gnoise(p + 31.7), gnoise(p - 47.3)); }

// Distance to the nearest and second nearest feature point
vec2 worley(vec3 p) {
	vec3 i = floor(p), f = p - i;
	vec2 d = vec2(9.0);
	NEIGHBOURS {
		vec3 o = NEIGHBOUR;
		vec3 r = o + hash33(i + o) - f;
		float l = dot(r, r);
		if (l < d.x) d = vec2(l, d.x); else if (l < d.y) d.y = l;
	}
	return sqrt(d);
}
mat2 rot2(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
`;

/** Per-pixel offset for ray marching. A 4x4 blur removes its pattern completely. */
export const DITHER = /* glsl */ `
float dither(vec2 pixel) { return fract(52.9829189 * fract(dot(floor(pixel), vec2(0.06711056, 0.00583715)))); }
`;
