import type { ActivityProfile, Vec3 } from '../types';
import type { CosmosSettings } from '../settings/SettingsTypes';
import { Random, TAU, clamp, smoothstep } from '../utils/MathUtils';

/**
 * Decides what happens on a star and when. Flares, prominences and mass ejections are separate
 * phenomena here as in nature: flares are sudden light, prominences are plasma hanging in
 * magnetic arches for a long time, ejections are clouds that leave for good. A large flare
 * may set off an ejection, and an ejection may carry a prominence away.
 */
export interface ActiveRegion {
	direction: Vec3;
	/** Angular size in radians. */
	size: number;
	/** 0 to 1; regions emerge and decay over minutes. */
	strength: number;
	age: number;
	life: number;
}

export type FlareClass = 'small' | 'medium' | 'large';

export interface Flare {
	direction: Vec3;
	class: FlareClass;
	peak: number;
	size: number;
	age: number;
	life: number;
	seed: number;
}

export interface Prominence {
	id: number;
	from: Vec3;
	to: Vec3;
	/** Height above the surface in stellar radii. */
	height: number;
	/** Arches stand on two feet; hedgerows are curtains of many short threads. */
	shape: 'arch' | 'hedgerow';
	brightness: number;
	age: number;
	life: number;
	seed: number;
	/** Set once an ejection tears it off. */
	erupting: number;
}

export interface Ejection {
	id: number;
	direction: Vec3;
	/** Stellar radii per second. */
	speed: number;
	width: number;
	brightness: number;
	age: number;
	life: number;
	seed: number;
}

export type ActivitySettings = Pick<
	CosmosSettings,
	'flares' | 'flareFrequency' | 'cmes' | 'cmeFrequency' | 'prominences' | 'stellarActivity' | 'disableExpensive'
>;

interface Rates {
	regions: number;
	/** Average seconds between events. */
	flare: number;
	ejection: number;
	/** Share of medium and large flares. */
	medium: number;
	large: number;
	prominences: number;
}

export const PROFILES: Record<ActivityProfile, Rates> = {
	quiet: { regions: 2, flare: 75, ejection: 900, medium: 0.05, large: 0, prominences: 2 },
	active: { regions: 5, flare: 22, ejection: 240, medium: 0.22, large: 0.02, prominences: 5 },
	'highly active': { regions: 9, flare: 8, ejection: 90, medium: 0.3, large: 0.06, prominences: 8 },
};

export const LIMITS = { regions: 10, flares: 6, prominences: 9, ejections: 2 } as const;

const FLARES: Record<FlareClass, { peak: [number, number]; size: [number, number]; life: [number, number] }> = {
	small: { peak: [0.5, 1.1], size: [0.025, 0.05], life: [5, 10] },
	medium: { peak: [1.3, 2.4], size: [0.05, 0.09], life: [10, 20] },
	large: { peak: [3, 5], size: [0.09, 0.16], life: [22, 40] },
};

export class StellarActivity {
	readonly regions: ActiveRegion[] = [];
	readonly flares: Flare[] = [];
	readonly prominences: Prominence[] = [];
	readonly ejections: Ejection[] = [];
	private readonly rng: Random;
	private nextId = 1;
	private untilFlare: number;
	private untilEjection: number;
	private untilProminence = 0;

	constructor(
		seed: number,
		readonly profile: ActivityProfile,
	) {
		this.rng = new Random(seed);
		const rates = PROFILES[profile];
		this.untilFlare = this.wait(rates.flare) * 0.6;
		this.untilEjection = this.wait(rates.ejection);
		for (let i = 0; i < rates.regions; i++) this.addRegion(true);
		for (let i = 0; i < Math.ceil(rates.prominences * 0.75); i++) this.addProminence(true);
	}

	/** Advances by `dt` seconds. */
	update(dt: number, settings: ActivitySettings): void {
		if (dt <= 0) return;
		const rates = PROFILES[this.profile];
		const level = settings.stellarActivity;

		advance(this.regions, dt);
		for (const region of this.regions) region.strength = smoothstep(0, 0.2, region.age / region.life) * (1 - smoothstep(0.65, 1, region.age / region.life));
		if (this.regions.length < Math.min(LIMITS.regions, Math.round(rates.regions * Math.min(level, 1.6)))) this.addRegion(false);

		advance(this.flares, dt);
		this.untilFlare -= dt * level * settings.flareFrequency;
		if (this.untilFlare <= 0) {
			this.untilFlare = this.wait(rates.flare);
			if (settings.flares) this.addFlare(rates, settings);
		}
		if (!settings.flares) this.flares.length = 0;

		for (const prominence of this.prominences) if (prominence.erupting > 0) prominence.erupting += dt / 14;
		advance(this.prominences, dt, (prominence) => prominence.erupting >= 1);
		this.untilProminence -= dt;
		if (!settings.prominences) this.prominences.length = 0;
		else if (this.untilProminence <= 0 && this.prominences.length < Math.min(LIMITS.prominences, Math.round(rates.prominences * Math.min(level, 1.8)))) {
			this.addProminence(false);
			this.untilProminence = this.rng.range(4, 22);
		}

		advance(this.ejections, dt);
		this.untilEjection -= dt * level * settings.cmeFrequency;
		if (this.untilEjection <= 0) {
			this.untilEjection = this.wait(rates.ejection);
			this.eject(settings);
		}
		if (!settings.cmes || settings.disableExpensive) this.ejections.length = 0;
	}

	/** Exponentially distributed waiting time: events are independent and irregular. */
	private wait(average: number): number {
		return -Math.log(1 - this.rng.next()) * average;
	}

	private addRegion(established: boolean): void {
		const { rng } = this;
		const life = rng.range(240, 700);
		// Spots keep to two belts on either side of the equator.
		const latitude = (rng.next() < 0.5 ? -1 : 1) * rng.range(0.1, 0.62);
		const longitude = rng.next() * TAU;
		const region: ActiveRegion = { direction: onSphere(latitude, longitude), size: rng.range(0.022, 0.06), strength: 0, age: established ? rng.range(0.2, 0.6) * life : 0, life };
		region.strength = established ? 1 : 0;
		this.regions.push(region);
	}

	private addFlare(rates: Rates, settings: ActivitySettings): void {
		if (this.flares.length >= LIMITS.flares) return;
		const { rng } = this;
		const draw = rng.next();
		const kind: FlareClass = draw < rates.large ? 'large' : draw < rates.large + rates.medium ? 'medium' : 'small';
		const region = this.regions.length > 0 && rng.next() < 0.9 ? rng.pick(this.regions) : null;
		const shape = FLARES[kind];
		const flare: Flare = {
			direction: region ? nearby(region.direction, region.size * 0.8, rng) : onSphere(rng.range(-1, 1), rng.next() * TAU),
			class: kind,
			peak: rng.range(...shape.peak),
			size: rng.range(...shape.size),
			life: rng.range(...shape.life),
			age: 0,
			seed: rng.next() * 1000,
		};
		this.flares.push(flare);
		if (kind === 'large' && rng.next() < 0.7) this.eject(settings, flare.direction);
	}

	private addProminence(established: boolean): void {
		const { rng } = this;
		const hedgerow = rng.next() < 0.35;
		const near = this.regions.length > 0 && rng.next() < 0.55 ? rng.pick(this.regions).direction : onSphere(rng.range(-0.95, 0.95), rng.next() * TAU);
		const span = hedgerow ? rng.range(0.25, 0.6) : rng.range(0.14, 0.5) * (rng.next() < 0.2 ? 1.5 : 1);
		const from = nearby(near, 0.06, rng);
		const life = rng.range(70, 220);
		this.prominences.push({
			id: this.nextId++,
			from,
			to: nearby(from, span, rng, true),
			height: hedgerow ? rng.range(0.06, 0.14) : span * rng.range(0.45, 0.95),
			shape: hedgerow ? 'hedgerow' : 'arch',
			brightness: rng.range(0.6, 1.2),
			age: established ? rng.range(0.15, 0.7) * life : 0,
			life,
			seed: rng.next() * 1000,
			erupting: 0,
		});
	}

	private eject(settings: ActivitySettings, at?: Vec3): void {
		if (!settings.cmes || settings.disableExpensive || this.ejections.length >= LIMITS.ejections) return;
		const { rng } = this;
		// Two clouds in the same part of the sky would melt into one shape.
		const free = (d: Vec3): boolean => this.ejections.every(({ direction: o }) => o[0] * d[0] + o[1] * d[1] + o[2] * d[2] < 0.2);
		if (at && !free(at)) return;
		const torn = at ? undefined : this.prominences.find((prominence) => prominence.erupting === 0 && prominence.shape === 'arch' && free(normalize(add(prominence.from, prominence.to))));
		const direction = at ?? (torn ? normalize(add(torn.from, torn.to)) : onSphere(rng.range(-0.8, 0.8), rng.next() * TAU));
		if (!free(direction)) return;
		if (torn) torn.erupting = 0.001;
		this.ejections.push({
			id: this.nextId++,
			direction,
			speed: rng.range(0.07, 0.13),
			width: rng.range(0.38, 0.72),
			brightness: rng.range(0.55, 1.2),
			age: 0,
			life: rng.range(32, 60),
			seed: rng.next() * 1000,
		});
	}
}

/** Brightness of a flare over its life: a steep rise, then a long decay. */
export function flareLight(flare: Pick<Flare, 'age' | 'life' | 'peak'>): number {
	const t = flare.age / flare.life;
	return flare.peak * smoothstep(0, 0.09, t) * Math.exp(-Math.max(0, t - 0.09) * 5) * (1 - smoothstep(0.8, 1, t));
}

/** Visibility of a prominence: it condenses slowly, stays, and drains away. */
export function prominenceLight(prominence: Prominence): number {
	const t = prominence.age / prominence.life;
	return prominence.brightness * smoothstep(0, 0.16, t) * (1 - smoothstep(0.8, 1, t)) * (1 - smoothstep(0.35, 1, prominence.erupting));
}

function advance<T extends { age: number; life: number }>(items: T[], dt: number, over: (item: T) => boolean = () => false): void {
	for (let i = items.length - 1; i >= 0; i--) {
		const item = items[i] as T;
		item.age += dt;
		if (item.age >= item.life || over(item)) items.splice(i, 1);
	}
}

const onSphere = (y: number, angle: number): Vec3 => {
	const r = Math.sqrt(Math.max(0, 1 - y * y));
	return [Math.cos(angle) * r, y, Math.sin(angle) * r];
};
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const normalize = (v: Vec3): Vec3 => {
	const length = Math.hypot(...v) || 1;
	return [v[0] / length, v[1] / length, v[2] / length];
};

/** A point within `angle` radians, or exactly that far away. */
function nearby(centre: Vec3, angle: number, rng: Random, exact = false): Vec3 {
	const helper: Vec3 = Math.abs(centre[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const east = normalize([helper[1] * centre[2] - helper[2] * centre[1], helper[2] * centre[0] - helper[0] * centre[2], helper[0] * centre[1] - helper[1] * centre[0]]);
	const north: Vec3 = [centre[1] * east[2] - centre[2] * east[1], centre[2] * east[0] - centre[0] * east[2], centre[0] * east[1] - centre[1] * east[0]];
	const turn = rng.next() * TAU;
	const reach = Math.tan(clamp(exact ? angle : angle * Math.sqrt(rng.next()), 0, 1.3));
	const x = Math.cos(turn) * reach;
	const y = Math.sin(turn) * reach;
	return normalize([centre[0] + east[0] * x + north[0] * y, centre[1] + east[1] * x + north[1] * y, centre[2] + east[2] * x + north[2] * y]);
}
