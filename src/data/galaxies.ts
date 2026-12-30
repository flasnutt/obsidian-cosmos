import type { GalaxyForm } from '../types';

export const GALAXY_IDS = ['milkyWay', 'andromeda', 'triangulum', 'whirlpool', 'pinwheel', 'sunflower', 'ngc1300', 'sombrero', 'centaurusA', 'm87', 'cartwheel', 'magellanic'] as const;
export type GalaxyId = (typeof GALAXY_IDS)[number];

export interface RealGalaxy {
	name: string;
	catalog: string;
	/** Diameter in light years. */
	diameter: number;
	/** Distance in light years; 0 for our own. */
	distance: number;
	kind: string;
	fact: string;
	/** Height of the camera above the disc in radians for the first look, close to how the galaxy is known from photographs. */
	view: number;
	form: GalaxyForm;
}

const form = (values: Partial<GalaxyForm> & Pick<GalaxyForm, 'type'>): GalaxyForm => ({
	arms: 2,
	pitch: 0.3,
	bulge: 0.4,
	dust: 0.8,
	warmth: 0.35,
	bar: 0,
	contrast: 0.8,
	patchiness: 0.4,
	starBirth: 0.6,
	ring: 0,
	ringWidth: 0.08,
	lopsided: 0,
	jet: 0,
	companion: 0,
	...values,
});

/** Real galaxies whose measured structure the generator can follow. */
export const GALAXIES: Record<GalaxyId, RealGalaxy> = {
	milkyWay: {
		name: 'Milky Way', catalog: 'Our own galaxy', diameter: 100_000, distance: 0, kind: 'Barred spiral, SBbc', view: 0.85,
		fact: 'Contains 100 to 400 billion stars. The Sun lies about 26,000 light years from the center and needs around 230 million years for one trip around it.',
		form: form({ type: 'barred', arms: 4, pitch: 0.22, bulge: 0.42, bar: 0.17, dust: 0.95, contrast: 0.72, patchiness: 0.5, starBirth: 0.7 }),
	},
	andromeda: {
		name: 'Andromeda Galaxy', catalog: 'M31', diameter: 152_000, distance: 2_500_000, kind: 'Spiral, SA(s)b', view: 0.36,
		fact: 'The nearest large galaxy and the most distant thing most people can see without a telescope. Star birth concentrates in a ring about 33,000 light years from its center.',
		form: form({ type: 'spiral', arms: 2, pitch: 0.145, bulge: 0.72, dust: 1, warmth: 0.55, contrast: 0.45, patchiness: 0.35, starBirth: 0.3, ring: 0.46, ringWidth: 0.07 }),
	},
	triangulum: {
		name: 'Triangulum Galaxy', catalog: 'M33', diameter: 60_000, distance: 2_730_000, kind: 'Spiral, SA(s)cd', view: 0.95,
		fact: 'The third largest member of the Local Group. It has hardly any bulge, and its nebula NGC 604 is about 1,500 light years across.',
		form: form({ type: 'spiral', arms: 2, pitch: 0.52, bulge: 0.08, dust: 0.45, warmth: 0.15, contrast: 0.42, patchiness: 1, starBirth: 1 }),
	},
	whirlpool: {
		name: 'Whirlpool Galaxy', catalog: 'M51', diameter: 76_000, distance: 31_000_000, kind: 'Grand design spiral, SA(s)bc', view: 1.15,
		fact: 'The first galaxy in which spiral arms were seen, in 1845. The pull of its small companion NGC 5195 keeps the arms this clear.',
		form: form({ type: 'spiral', arms: 2, pitch: 0.33, bulge: 0.30, dust: 1, warmth: 0.3, contrast: 1, patchiness: 0.25, starBirth: 0.95, companion: 1 }),
	},
	pinwheel: {
		name: 'Pinwheel Galaxy', catalog: 'M101', diameter: 170_000, distance: 21_000_000, kind: 'Spiral, SAB(rs)cd', view: 1.3,
		fact: 'Noticeably lopsided after a close encounter. More than 1,000 bright clouds of newborn stars have been counted in its arms.',
		form: form({ type: 'spiral', arms: 4, pitch: 0.40, bulge: 0.12, dust: 0.6, warmth: 0.15, contrast: 0.68, patchiness: 0.7, starBirth: 0.95, lopsided: 0.55 }),
	},
	sunflower: {
		name: 'Sunflower Galaxy', catalog: 'M63', diameter: 98_000, distance: 29_000_000, kind: 'Flocculent spiral, SA(rs)bc', view: 0.62,
		fact: 'Its arms are broken into many short pieces, probably because local bursts of star formation shape them rather than one great wave.',
		form: form({ type: 'spiral', arms: 5, pitch: 0.24, bulge: 0.34, dust: 0.9, warmth: 0.4, contrast: 0.38, patchiness: 1, starBirth: 0.55 }),
	},
	ngc1300: {
		name: 'NGC 1300', catalog: 'NGC 1300', diameter: 110_000, distance: 61_000_000, kind: 'Barred spiral, SB(rs)bc', view: 1.05,
		fact: 'A textbook barred spiral. Its straight bar funnels gas inward, where it forms a small spiral of its own about 3,000 light years wide.',
		form: form({ type: 'barred', arms: 2, pitch: 0.21, bulge: 0.24, bar: 0.40, dust: 0.85, warmth: 0.35, contrast: 0.95, patchiness: 0.4, starBirth: 0.6 }),
	},
	sombrero: {
		name: 'Sombrero Galaxy', catalog: 'M104', diameter: 105_000, distance: 31_000_000, kind: 'Spiral with a giant bulge, SA(s)a', view: 0.11,
		fact: 'A thick ring of dust circles an unusually large and bright bulge. In its center sits a black hole of about a billion solar masses.',
		form: form({ type: 'lenticular', arms: 2, pitch: 0.1, bulge: 1.7, dust: 1.5, warmth: 0.75, contrast: 0.1, patchiness: 0.3, starBirth: 0.05, ring: 0.74, ringWidth: 0.10 }),
	},
	centaurusA: {
		name: 'Centaurus A', catalog: 'NGC 5128', diameter: 60_000, distance: 12_000_000, kind: 'Peculiar elliptical', view: 0.16,
		fact: 'It swallowed a spiral galaxy, whose dust still forms the dark band across it. Its black hole drives jets thousands of light years long.',
		form: form({ type: 'elliptical', bulge: 1, dust: 1.6, warmth: 0.6, starBirth: 0.7, ring: 0.36, ringWidth: 0.12, jet: 0.35 }),
	},
	m87: {
		name: 'Messier 87', catalog: 'M87', diameter: 132_000, distance: 53_000_000, kind: 'Giant elliptical, E0', view: 0.5,
		fact: 'Home of the first black hole ever imaged, in 2019, with 6.5 billion solar masses. It shoots out a jet about 5,000 light years long.',
		form: form({ type: 'elliptical', bulge: 1.3, dust: 0, warmth: 0.9, starBirth: 0, jet: 1 }),
	},
	cartwheel: {
		name: 'Cartwheel Galaxy', catalog: 'ESO 350-40', diameter: 150_000, distance: 500_000_000, kind: 'Ring galaxy', view: 0.95,
		fact: 'A smaller galaxy fell straight through its middle some hundred million years ago. The shock spread outward like a ripple and lights up a ring of new stars.',
		form: form({ type: 'spiral', arms: 7, pitch: 0.75, bulge: 0.20, dust: 0.5, warmth: 0.45, contrast: 0.3, patchiness: 0.7, starBirth: 0.95, ring: 0.80, ringWidth: 0.075 }),
	},
	magellanic: {
		name: 'Large Magellanic Cloud', catalog: 'LMC', diameter: 32_000, distance: 160_000, kind: 'Magellanic spiral, SB(s)m', view: 1.1,
		fact: 'A satellite of the Milky Way, visible from the southern hemisphere. The supernova of 1987 exploded here, near the Tarantula Nebula.',
		form: form({ type: 'irregular', arms: 1, pitch: 0.6, bulge: 0.1, bar: 0.30, dust: 0.4, warmth: 0.2, contrast: 0.4, patchiness: 1, starBirth: 1, lopsided: 0.7 }),
	},
};
