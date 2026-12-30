import type { BodyId } from '../data/solarSystem';
import type { Vec3 } from '../types';
import type { Air } from './PlanetRenderer';
import type { MapName } from './RealMaps';

/** Kinds of ground known to the surface shader, in the order it numbers them. */
export const GROUNDS = ['cratered', 'icy', 'gas', 'earth', 'dusty', 'volcanic', 'clouds', 'paleGas'] as const;

export interface RealLook {
	map: MapName | null;
	relief?: MapName;
	ground: (typeof GROUNDS)[number];
	/** Strength of generated detail finer than the map. */
	grain: number;
	/** How strongly brightness in the map is read as height. Low where shading is already part of the map. */
	bump: number;
	/** Two tones for bodies without a map. */
	tints?: [Vec3, Vec3];
	air?: Air;
	gas?: boolean;
	rings?: 0 | 1 | 2 | 3;
	/** Colour as a distant point of light. */
	point: Vec3;
}

const rock = (map: MapName, point: Vec3, bump = 0.25, grain = 1): RealLook => ({ map, ground: 'cratered', grain, bump, point });
const ice = (map: MapName, point: Vec3, bump = 0.2, grain = 0.8): RealLook => ({ map, ground: 'icy', grain, bump, point });
const air = (depth: Vec3, haze: number, height: number, clouds = 0): Air => ({ depth, haze, height, clouds });

/**
 * How each real world is drawn. Optical depths follow measured atmospheres; scale heights are a
 * little larger than in nature, because a true one would be thinner than a pixel.
 */
export const REAL_LOOKS: Record<BodyId, RealLook> = {
	sun: { map: null, ground: 'clouds', grain: 0, bump: 0, point: [1, 0.9, 0.7] },
	mercury: rock('mercury', [0.62, 0.58, 0.54], 0.5),
	venus: { map: null, ground: 'clouds', grain: 1, bump: 0, tints: [[0.70, 0.60, 0.42], [0.86, 0.80, 0.66]], air: air([0.05, 0.07, 0.08], 0.16, 0.005), gas: true, point: [1, 0.95, 0.8] },
	earth: { map: 'earth', ground: 'earth', grain: 1, bump: 0.2, air: air([0.020, 0.052, 0.125], 0.008, 0.0040, 1), point: [0.45, 0.62, 1] },
	moon: { map: 'moon', relief: 'moonheight', ground: 'cratered', grain: 0.55, bump: 0.1, point: [0.72, 0.70, 0.67] },
	mars: { map: 'mars', ground: 'dusty', grain: 1, bump: 0.35, air: air([0.030, 0.026, 0.020], 0.035, 0.0055), point: [1, 0.52, 0.30] },
	phobos: rock('phobos', [0.42, 0.38, 0.34], 0.6),
	deimos: rock('deimos', [0.46, 0.42, 0.37], 0.6),
	jupiter: { map: 'jupiter', ground: 'gas', grain: 1, bump: 0, gas: true, air: air([0.018, 0.026, 0.040], 0.03, 0.0028), point: [0.95, 0.84, 0.70] },
	io: { map: 'io', ground: 'volcanic', grain: 0.5, bump: 0.12, point: [0.95, 0.85, 0.50] },
	europa: ice('europa', [0.92, 0.88, 0.80], 0.12),
	ganymede: ice('ganymede', [0.66, 0.60, 0.54]),
	callisto: rock('callisto', [0.42, 0.38, 0.33]),
	saturn: { map: 'saturn', ground: 'gas', grain: 0.7, bump: 0, gas: true, rings: 1, air: air([0.022, 0.030, 0.040], 0.04, 0.0036), point: [0.95, 0.86, 0.66] },
	mimas: ice('mimas', [0.80, 0.80, 0.80], 0.1, 0.6),
	enceladus: ice('enceladus', [1, 1, 1], 0.1, 0.4),
	tethys: ice('tethys', [0.88, 0.88, 0.87], 0.1, 0.5),
	dione: ice('dione', [0.78, 0.78, 0.78], 0.1, 0.5),
	rhea: ice('rhea', [0.78, 0.77, 0.76], 0.1, 0.5),
	titan: { map: null, ground: 'paleGas', grain: 0.3, bump: 0, tints: [[0.60, 0.36, 0.12], [0.66, 0.41, 0.15]], air: air([0.16, 0.09, 0.05], 0.12, 0.013), gas: true, point: [0.90, 0.62, 0.28] },
	iapetus: ice('iapetus', [0.55, 0.50, 0.45], 0.12),
	uranus: { map: null, ground: 'paleGas', grain: 0.5, bump: 0, tints: [[0.42, 0.64, 0.68], [0.50, 0.71, 0.74]], air: air([0.020, 0.045, 0.060], 0.05, 0.004), gas: true, rings: 2, point: [0.62, 0.86, 0.90] },
	miranda: ice('miranda', [0.66, 0.66, 0.65], 0.3),
	ariel: ice('ariel', [0.72, 0.70, 0.67], 0.4),
	umbriel: rock('umbriel', [0.42, 0.42, 0.42], 0.4),
	titania: ice('titania', [0.62, 0.58, 0.54], 0.3),
	oberon: rock('oberon', [0.56, 0.52, 0.48], 0.25),
	neptune: { map: 'neptune', ground: 'gas', grain: 0.8, bump: 0, gas: true, air: air([0.018, 0.050, 0.085], 0.04, 0.0042), rings: 3, point: [0.45, 0.66, 0.95] },
	triton: ice('triton', [0.86, 0.80, 0.76], 0.25),
	pluto: { map: 'pluto', ground: 'icy', grain: 1, bump: 0.3, air: air([0.0016, 0.0034, 0.0066], 0.0004, 0.012), point: [0.82, 0.70, 0.58] },
	charon: ice('charon', [0.60, 0.57, 0.55], 0.25),
};
