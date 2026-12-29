export const TAU = Math.PI * 2;

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const smoothstep = (edge0: number, edge1: number, x: number): number => {
	const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
	return t * t * (3 - 2 * t);
};

/** Slow start, slow end, no visible corner at either side. */
export const easeInOut = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** Frame-rate independent approach factor for `value += (target - value) * damping(...)`. */
export const damping = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** 53-bit string hash (cyrb53). Good enough to name bodies and seed generators. */
export function hashString(text: string, seed = 0): number {
	let h1 = 0xdeadbeef ^ seed;
	let h2 = 0x41c6ce57 ^ seed;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		h1 = Math.imul(h1 ^ c, 2654435761);
		h2 = Math.imul(h2 ^ c, 1597334677);
	}
	h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
	h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
	return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** Small seeded generator (mulberry32). The same seed always gives the same sequence. */
export class Random {
	private state: number;

	constructor(seed: number) {
		this.state = seed >>> 0;
	}

	next(): number {
		this.state = (this.state + 0x6d2b79f5) >>> 0;
		let t = this.state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	range(min: number, max: number): number {
		return min + (max - min) * this.next();
	}

	gaussian(): number {
		return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(TAU * this.next());
	}

	pick<T>(items: readonly T[]): T {
		return items[Math.floor(this.next() * items.length)] as T;
	}

	weighted<T>(items: readonly (readonly [T, number])[]): T {
		const total = items.reduce((sum, [, weight]) => sum + weight, 0);
		let at = this.next() * total;
		for (const [item, weight] of items) {
			at -= weight;
			if (at <= 0) return item;
		}
		return (items[items.length - 1] as readonly [T, number])[0];
	}

	direction(): [number, number, number] {
		const z = this.range(-1, 1);
		const a = this.next() * TAU;
		const r = Math.sqrt(1 - z * z);
		return [r * Math.cos(a), z, r * Math.sin(a)];
	}
}

/** Approximate colour of a black body as linear RGB with a maximum of 1. */
export function blackbody(kelvin: number): [number, number, number] {
	const t = clamp(kelvin, 1500, 40000) / 100;
	const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
	const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
	const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
	const linear = (v: number): number => Math.pow(clamp(v, 0, 255) / 255, 2.2);
	return [linear(r), linear(g), linear(b)];
}

/** Angle of a spiral arm at the given distance from the centre. The galaxy shader uses the same curve. */
export const armAngle = (r: number, pitch: number): number => Math.log(Math.max(r, 0.02) / 0.1) / Math.tan(pitch);
