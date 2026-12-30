/**
 * The real Solar System. Sizes, masses and rotation follow the NASA planetary fact sheets and the
 * IAU working group on cartographic coordinates; orbits use the JPL mean elements for 1800 to 2050.
 * Pure data and arithmetic: nothing here draws anything.
 */
export const BODY_IDS = [
	'sun',
	'mercury',
	'venus',
	'earth',
	'moon',
	'mars',
	'phobos',
	'deimos',
	'jupiter',
	'io',
	'europa',
	'ganymede',
	'callisto',
	'saturn',
	'mimas',
	'enceladus',
	'tethys',
	'dione',
	'rhea',
	'titan',
	'iapetus',
	'uranus',
	'miranda',
	'ariel',
	'umbriel',
	'titania',
	'oberon',
	'neptune',
	'triton',
	'pluto',
	'charon',
] as const;
export type BodyId = (typeof BODY_IDS)[number];

export type BodyClass = 'star' | 'planet' | 'dwarf planet' | 'moon';

export interface PlanetElements {
	/** Semi-major axis in astronomical units. */
	a: number;
	e: number;
	/** Angles in degrees: inclination, mean longitude, longitude of perihelion, ascending node. */
	i: number;
	L: number;
	peri: number;
	node: number;
	/** Degrees of mean longitude per Julian century. */
	rate: number;
}

export interface MoonElements {
	/** Semi-major axis in kilometres. */
	a: number;
	e: number;
	/** Inclination to the planet's equator in degrees, or to the ecliptic for Earth's Moon. */
	i: number;
	/** Days for one orbit; negative against the planet's rotation. */
	period: number;
	/** Mean longitude at J2000 in degrees, where it is known. Other moons start at an arbitrary place. */
	L?: number;
}

export interface RealBody {
	id: BodyId;
	name: string;
	class: BodyClass;
	parent: BodyId | null;
	/** Mean radius in kilometres. */
	radius: number;
	/** Shape relative to the mean radius, for bodies that are visibly not spheres: towards the planet, along the orbit, polar. */
	axes?: [number, number, number];
	/** Kilograms. */
	mass: number;
	/** Metres per second squared at the surface or cloud tops. */
	gravity: number;
	/** Hours for one turn against the stars; negative for backwards rotation. */
	rotation: number;
	/** Direction of the north pole in equatorial coordinates, degrees. */
	pole: [number, number];
	/** Prime meridian at J2000 and its motion per day, degrees. Moons always face their planet instead. */
	spin?: [number, number];
	orbit?: PlanetElements;
	moonOrbit?: MoonElements;
}

const DEG = Math.PI / 180;
export const AU = 149_597_870.7;
/** Kilometres in one scene unit at true scale. */
export const KM_PER_UNIT = 1e6;
export const J2000 = Date.UTC(2000, 0, 1, 12);
const DAY = 86_400_000;
export const daysSinceJ2000 = (time: number): number => (time - J2000) / DAY;

type Row = Omit<RealBody, 'id' | 'name'>;
const ROWS: Record<BodyId, Row> = {
	sun: { class: 'star', parent: null, radius: 695_700, mass: 1.9885e30, gravity: 274, rotation: 609.12, pole: [286.13, 63.87], spin: [84.176, 14.1844] },
	mercury: { class: 'planet', parent: 'sun', radius: 2439.7, mass: 3.301e23, gravity: 3.7, rotation: 1407.6, pole: [281.01, 61.414], spin: [329.5988, 6.1385108], orbit: { a: 0.38709927, e: 0.20563593, i: 7.00497902, L: 252.2503235, peri: 77.45779628, node: 48.33076593, rate: 149472.67411175 } },
	venus: { class: 'planet', parent: 'sun', radius: 6051.8, mass: 4.8673e24, gravity: 8.87, rotation: -5832.5, pole: [272.76, 67.16], spin: [160.2, -1.4813688], orbit: { a: 0.72333566, e: 0.00677672, i: 3.39467605, L: 181.9790995, peri: 131.60246718, node: 76.67984255, rate: 58517.81538729 } },
	earth: { class: 'planet', parent: 'sun', radius: 6371, axes: [1.0011, 1.0011, 0.9978], mass: 5.9722e24, gravity: 9.8, rotation: 23.9345, pole: [0, 90], spin: [190.147, 360.9856235], orbit: { a: 1.00000261, e: 0.01671123, i: -0.00001531, L: 100.46457166, peri: 102.93768193, node: 0, rate: 35999.37244981 } },
	moon: { class: 'moon', parent: 'earth', radius: 1737.4, mass: 7.346e22, gravity: 1.62, rotation: 655.72, pole: [269.9949, 66.5392], moonOrbit: { a: 384_400, e: 0.0549, i: 5.145, period: 27.321661, L: 218.316 } },
	mars: { class: 'planet', parent: 'sun', radius: 3389.5, axes: [1.002, 1.002, 0.996], mass: 6.4169e23, gravity: 3.71, rotation: 24.6229, pole: [317.68143, 52.8865], spin: [176.63, 350.89198226], orbit: { a: 1.52371034, e: 0.0933941, i: 1.84969142, L: -4.55343205, peri: -23.94362959, node: 49.55953891, rate: 19140.30268499 } },
	phobos: { class: 'moon', parent: 'mars', radius: 11.08, axes: [1.173, 1.029, 0.821], mass: 1.0659e16, gravity: 0.0057, rotation: 7.654, pole: [317.68, 52.89], moonOrbit: { a: 9376, e: 0.0151, i: 1.08, period: 0.31891 } },
	deimos: { class: 'moon', parent: 'mars', radius: 6.2, axes: [1.258, 0.968, 0.823], mass: 1.4762e15, gravity: 0.003, rotation: 30.3, pole: [317.68, 52.89], moonOrbit: { a: 23_463, e: 0.0002, i: 1.79, period: 1.26244 } },
	jupiter: { class: 'planet', parent: 'sun', radius: 69_911, axes: [1.0226, 1.0226, 0.9563], mass: 1.89813e27, gravity: 24.79, rotation: 9.925, pole: [268.057, 64.495], spin: [284.95, 870.536], orbit: { a: 5.202887, e: 0.04838624, i: 1.30439695, L: 34.39644051, peri: 14.72847983, node: 100.47390909, rate: 3034.74612775 } },
	io: { class: 'moon', parent: 'jupiter', radius: 1821.6, mass: 8.932e22, gravity: 1.8, rotation: 42.46, pole: [268.05, 64.5], moonOrbit: { a: 421_800, e: 0.0041, i: 0.04, period: 1.769138, L: 106.077 } },
	europa: { class: 'moon', parent: 'jupiter', radius: 1560.8, mass: 4.8e22, gravity: 1.31, rotation: 85.23, pole: [268.08, 64.51], moonOrbit: { a: 671_100, e: 0.009, i: 0.47, period: 3.551181, L: 175.732 } },
	ganymede: { class: 'moon', parent: 'jupiter', radius: 2631.2, mass: 1.4819e23, gravity: 1.43, rotation: 171.71, pole: [268.2, 64.57], moonOrbit: { a: 1_070_400, e: 0.0013, i: 0.18, period: 7.154553, L: 120.559 } },
	callisto: { class: 'moon', parent: 'jupiter', radius: 2410.3, mass: 1.0759e23, gravity: 1.24, rotation: 400.54, pole: [268.72, 64.83], moonOrbit: { a: 1_882_700, e: 0.0074, i: 0.19, period: 16.689017, L: 84.445 } },
	saturn: { class: 'planet', parent: 'sun', radius: 58_232, axes: [1.0349, 1.0349, 0.9335], mass: 5.6832e26, gravity: 10.44, rotation: 10.656, pole: [40.589, 83.537], spin: [38.9, 810.7939024], orbit: { a: 9.53667594, e: 0.05386179, i: 2.48599187, L: 49.95424423, peri: 92.59887831, node: 113.66242448, rate: 1222.49362201 } },
	mimas: { class: 'moon', parent: 'saturn', radius: 198.2, axes: [1.048, 0.991, 0.962], mass: 3.75e19, gravity: 0.064, rotation: 22.62, pole: [40.66, 83.52], moonOrbit: { a: 185_540, e: 0.0196, i: 1.57, period: 0.942422 } },
	enceladus: { class: 'moon', parent: 'saturn', radius: 252.1, mass: 1.08e20, gravity: 0.113, rotation: 32.89, pole: [40.66, 83.52], moonOrbit: { a: 238_040, e: 0.0047, i: 0.01, period: 1.370218 } },
	tethys: { class: 'moon', parent: 'saturn', radius: 531.1, mass: 6.174e20, gravity: 0.146, rotation: 45.31, pole: [40.66, 83.52], moonOrbit: { a: 294_670, e: 0.0001, i: 1.12, period: 1.887802 } },
	dione: { class: 'moon', parent: 'saturn', radius: 561.4, mass: 1.0955e21, gravity: 0.232, rotation: 65.69, pole: [40.66, 83.52], moonOrbit: { a: 377_420, e: 0.0022, i: 0.02, period: 2.736915 } },
	rhea: { class: 'moon', parent: 'saturn', radius: 763.8, mass: 2.3065e21, gravity: 0.264, rotation: 108.44, pole: [40.38, 83.55], moonOrbit: { a: 527_070, e: 0.001, i: 0.35, period: 4.518212 } },
	titan: { class: 'moon', parent: 'saturn', radius: 2574.7, mass: 1.3452e23, gravity: 1.352, rotation: 382.68, pole: [39.4827, 83.4279], moonOrbit: { a: 1_221_870, e: 0.0288, i: 0.33, period: 15.945 } },
	iapetus: { class: 'moon', parent: 'saturn', radius: 734.5, mass: 1.8056e21, gravity: 0.223, rotation: 1903.7, pole: [318.16, 75.03], moonOrbit: { a: 3_560_840, e: 0.0286, i: 15.47, period: 79.3215 } },
	uranus: { class: 'planet', parent: 'sun', radius: 25_362, axes: [1.0078, 1.0078, 0.9847], mass: 8.6811e25, gravity: 8.87, rotation: -17.24, pole: [257.311, -15.175], spin: [203.81, -501.1600928], orbit: { a: 19.18916464, e: 0.04725744, i: 0.77263783, L: 313.23810451, peri: 170.9542763, node: 74.01692503, rate: 428.48202785 } },
	miranda: { class: 'moon', parent: 'uranus', radius: 235.8, mass: 6.4e19, gravity: 0.077, rotation: 33.92, pole: [257.43, -15.08], moonOrbit: { a: 129_900, e: 0.0013, i: 4.34, period: -1.413479 } },
	ariel: { class: 'moon', parent: 'uranus', radius: 578.9, mass: 1.251e21, gravity: 0.249, rotation: 60.49, pole: [257.43, -15.1], moonOrbit: { a: 190_900, e: 0.0012, i: 0.04, period: -2.520379 } },
	umbriel: { class: 'moon', parent: 'uranus', radius: 584.7, mass: 1.275e21, gravity: 0.249, rotation: 99.46, pole: [257.43, -15.1], moonOrbit: { a: 266_000, e: 0.0039, i: 0.13, period: -4.144177 } },
	titania: { class: 'moon', parent: 'uranus', radius: 788.9, mass: 3.4e21, gravity: 0.365, rotation: 208.94, pole: [257.43, -15.1], moonOrbit: { a: 436_300, e: 0.0011, i: 0.08, period: -8.705872 } },
	oberon: { class: 'moon', parent: 'uranus', radius: 761.4, mass: 3.076e21, gravity: 0.354, rotation: 323.12, pole: [257.43, -15.1], moonOrbit: { a: 583_500, e: 0.0014, i: 0.07, period: -13.463239 } },
	neptune: { class: 'planet', parent: 'sun', radius: 24_622, axes: [1.0058, 1.0058, 0.9886], mass: 1.02409e26, gravity: 11.15, rotation: 16.11, pole: [299.36, 43.46], spin: [253.18, 536.3128492], orbit: { a: 30.06992276, e: 0.00859048, i: 1.77004347, L: -55.12002969, peri: 44.96476227, node: 131.78422574, rate: 218.45945325 } },
	triton: { class: 'moon', parent: 'neptune', radius: 1353.4, mass: 2.139e22, gravity: 0.779, rotation: 141.05, pole: [299.36, 41.17], moonOrbit: { a: 354_759, e: 0.000016, i: 23.115, period: -5.876854 } },
	pluto: { class: 'dwarf planet', parent: 'sun', radius: 1188.3, mass: 1.303e22, gravity: 0.62, rotation: -153.2928, pole: [132.993, -6.163], spin: [302.695, 56.3625225], orbit: { a: 39.48211675, e: 0.2488273, i: 17.14001206, L: 238.92903833, peri: 224.06891629, node: 110.30393684, rate: 145.20780515 } },
	charon: { class: 'moon', parent: 'pluto', radius: 606, mass: 1.586e21, gravity: 0.288, rotation: 153.29, pole: [132.993, -6.163], moonOrbit: { a: 19_591, e: 0.0002, i: 0.08, period: 6.38723 } },
};

export const SOLAR_SYSTEM: ReadonlyMap<BodyId, RealBody> = new Map(
	BODY_IDS.map((id) => [id, { id, name: id.charAt(0).toUpperCase() + id.slice(1), ...ROWS[id] }]),
);
export const bodyOf = (id: BodyId): RealBody => SOLAR_SYSTEM.get(id) as RealBody;
export const moonsOf = (id: BodyId): RealBody[] => [...SOLAR_SYSTEM.values()].filter((body) => body.parent === id && body.class === 'moon');

export type Vec = [number, number, number];
const OBLIQUITY = 23.43928 * DEG;

/** Ecliptic coordinates with north up, as the scenes use them: x stays, north becomes y. */
const toScene = ([x, y, z]: Vec): Vec => [x, z, -y];
const equatorialToScene = ([x, y, z]: Vec): Vec =>
	toScene([x, y * Math.cos(OBLIQUITY) + z * Math.sin(OBLIQUITY), z * Math.cos(OBLIQUITY) - y * Math.sin(OBLIQUITY)]);
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: Vec, s: number, b: Vec, t: number): Vec => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
const normalize = (v: Vec): Vec => {
	const length = Math.hypot(...v) || 1;
	return [v[0] / length, v[1] / length, v[2] / length];
};

/** Direction in the scene of a point in the sky, from right ascension and declination in degrees. */
export const equatorialDirection = (ra: number, dec: number): Vec =>
	equatorialToScene([Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)]);

/** Solves Kepler's equation. */
function eccentricAnomaly(mean: number, e: number): number {
	let E = mean + e * Math.sin(mean);
	for (let i = 0; i < 6; i++) E -= (E - e * Math.sin(E) - mean) / (1 - e * Math.cos(E));
	return E;
}

/** Direction of the north pole, for bodies turning backwards the one the IAU calls north. */
export function poleOf(body: RealBody): Vec {
	return equatorialDirection(...body.pole);
}

/** Where the equator of a body rises through the reference plane; the prime meridian is counted from here. */
function equatorNode(body: RealBody): Vec {
	const ra = (body.pole[0] + 90) * DEG;
	return equatorialToScene([Math.cos(ra), Math.sin(ra), 0]);
}

/** A point on an orbit in kilometres; the argument is the eccentric anomaly. */
export type Path = (E: number) => Vec;

/** An ellipse around the central body, from the direction of its lowest point and the direction of motion there. */
const ellipse = (low: Vec, ahead: Vec, a: number, e: number): Path => {
	const b = a * Math.sqrt(1 - e * e);
	return (E) => mix(low, a * (Math.cos(E) - e), ahead, b * Math.sin(E));
};

/** The path of a body around the Sun or its planet, and where on it the body is. */
export function orbitOf(body: RealBody, days: number): { path: Path; at: number } | null {
	if (body.orbit) {
		const { a, e, i, L, peri, node, rate } = body.orbit;
		const [w, O, I] = [(peri - node) * DEG, node * DEG, i * DEG];
		const rise = toScene([Math.cos(O), Math.sin(O), 0]);
		const up = toScene([-Math.sin(O) * Math.cos(I), Math.cos(O) * Math.cos(I), Math.sin(I)]);
		const path = ellipse(mix(rise, Math.cos(w), up, Math.sin(w)), mix(rise, -Math.sin(w), up, Math.cos(w)), a * AU, e);
		return { path, at: eccentricAnomaly((((L - peri + (rate * days) / 36525) % 360) + 360) * DEG, e) };
	}
	if (!body.moonOrbit) return null;
	const { a, e, i, period, L } = body.moonOrbit;
	const host = bodyOf(body.parent as BodyId);
	// Earth's Moon follows the ecliptic. Its node turns once in 18.6 years and its lowest point in 8.85 years.
	const lunar = body.id === 'moon';
	const pole: Vec = lunar ? [0, 1, 0] : poleOf(host);
	const start: Vec = lunar ? [1, 0, 0] : normalize(equatorNode(host));
	const side = cross(pole, start);
	const node = lunar ? (125.045 - 0.0529538 * days) * DEG : 0;
	const mean = lunar ? 134.963 + 13.064993 * days : (L ?? (body.radius * 137.508) % 360) + (360 / period) * days;
	const w = lunar ? (218.316 + 13.176396 * days - mean) * DEG - node : 0;
	const rise = mix(start, Math.cos(node), side, Math.sin(node));
	const up = mix(cross(pole, rise), Math.cos(i * DEG), pole, Math.sin(i * DEG));
	const path = ellipse(mix(rise, Math.cos(w), up, Math.sin(w)), mix(rise, -Math.sin(w), up, Math.cos(w)), a, e);
	return { path, at: eccentricAnomaly((mean % 360) * DEG, e) };
}

/** Position in kilometres relative to the Sun, or relative to the planet for moons. */
export function positionOf(body: RealBody, days: number): Vec {
	const orbit = orbitOf(body, days);
	return orbit ? orbit.path(orbit.at) : [0, 0, 0];
}

/** Axes of the body at a time: where longitude 0 on the equator points, and the north pole. */
export function orientationOf(body: RealBody, days: number): { meridian: Vec; pole: Vec } {
	const pole = poleOf(body);
	if (body.spin) {
		const angle = ((body.spin[0] + body.spin[1] * days) % 360) * DEG;
		const node = normalize(equatorNode(body));
		return { meridian: mix(node, Math.cos(angle), cross(pole, node), Math.sin(angle)), pole };
	}
	// Bound rotation: the same side always faces the planet.
	const [x, y, z] = positionOf(body, days);
	const toPlanet = normalize([-x, -y, -z]);
	const along = toPlanet[0] * pole[0] + toPlanet[1] * pole[1] + toPlanet[2] * pole[2];
	return { meridian: normalize(mix(toPlanet, 1, pole, -along)), pole };
}

/** The point on the surface where the Sun stands overhead, in degrees of latitude and east longitude. */
export function subsolarPoint(body: RealBody, days: number): { latitude: number; longitude: number } {
	const own = positionOf(body, days);
	const host = body.class === 'moon' ? positionOf(bodyOf(body.parent as BodyId), days) : [0, 0, 0];
	const sun = normalize([-(own[0] + (host[0] as number)), -(own[1] + (host[1] as number)), -(own[2] + (host[2] as number))]);
	const { meridian, pole } = orientationOf(body, days);
	const east = cross(pole, meridian);
	const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
	return { latitude: Math.asin(dot(sun, pole)) / DEG, longitude: Math.atan2(dot(sun, east), dot(sun, meridian)) / DEG };
}

export type SolarScale = 'true' | 'compressed';

/** Radius in scene units. True scale keeps every proportion; the compressed one keeps the order of sizes. */
export const sceneRadius = (body: RealBody, scale: SolarScale): number =>
	scale === 'true' ? body.radius / KM_PER_UNIT : body.id === 'sun' ? 9 : 0.95 * (body.radius / 6371) ** 0.52;

/** Turns a distance in kilometres into scene units. */
export function sceneDistance(body: RealBody, km: number, scale: SolarScale): number {
	if (scale === 'true') return km / KM_PER_UNIT;
	if (body.class !== 'moon') return 16 + 24 * (km / AU) ** 0.62;
	const host = bodyOf(body.parent as BodyId);
	return sceneRadius(host, scale) * (1.35 + 1.05 * Math.log(1 + km / host.radius));
}
