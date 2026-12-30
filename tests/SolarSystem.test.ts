import { describe, expect, it } from 'vitest';
import { AU, SOLAR_SYSTEM, bodyOf, daysSinceJ2000, positionOf, sceneDistance, subsolarPoint } from '../src/data/solarSystem';

const G = 6.6743e-11;
const at = (...args: [number, number, number, number, number]): number => daysSinceJ2000(Date.UTC(...args));
const length = (v: readonly number[]): number => Math.hypot(...v);

describe('physical data', () => {
	it('has gravity that follows from mass and radius', () => {
		for (const body of SOLAR_SYSTEM.values()) {
			const expected = (G * body.mass) / (body.radius * 1000) ** 2;
			// Fast rotation lightens the giants, and tiny moons are far from round.
			const tolerance = body.radius < 20 ? 0.2 : body.radius > 20000 ? 0.08 : 0.03;
			expect(Math.abs(body.gravity / expected - 1), body.id).toBeLessThan(tolerance);
		}
	});

	it('has orbits that obey Kepler', () => {
		for (const body of SOLAR_SYSTEM.values()) {
			if (!body.parent) continue;
			const mass = bodyOf(body.parent).mass + body.mass;
			const a = body.orbit ? body.orbit.a * AU : (body.moonOrbit?.a ?? 0);
			const period = body.orbit ? (360 / body.orbit.rate) * 36525 : Math.abs(body.moonOrbit?.period ?? 0);
			const expected = (2 * Math.PI * Math.sqrt((a * 1000) ** 3 / (G * mass))) / 86400;
			expect(Math.abs(period / expected - 1), body.id).toBeLessThan(0.02);
		}
	});
});

describe('positions', () => {
	it('puts Earth closest to the Sun in early January', () => {
		const january = length(positionOf(bodyOf('earth'), at(2026, 0, 3, 17, 0))) / AU;
		const july = length(positionOf(bodyOf('earth'), at(2026, 6, 6, 17, 0))) / AU;
		expect(january).toBeCloseTo(0.9833, 3);
		expect(july).toBeCloseTo(1.0167, 3);
	});

	it('lights Earth as the real Sun does', () => {
		const june = subsolarPoint(bodyOf('earth'), at(2026, 5, 21, 12, 0));
		expect(june.latitude).toBeCloseTo(23.4, 0);
		expect(Math.abs(june.longitude)).toBeLessThan(2);
		const march = subsolarPoint(bodyOf('earth'), at(2026, 2, 20, 18, 0));
		expect(Math.abs(march.latitude)).toBeLessThan(0.5);
		expect(Math.abs(march.longitude + 88)).toBeLessThan(3);
	});

	it('lines up Sun, Moon and Earth for the total eclipse of 12 August 2026', () => {
		const days = at(2026, 7, 12, 17, 46);
		const earth = positionOf(bodyOf('earth'), days);
		const moon = positionOf(bodyOf('moon'), days);
		const dot = -(earth[0] * moon[0] + earth[1] * moon[1] + earth[2] * moon[2]) / (length(earth) * length(moon));
		// Mean elements leave out the smaller tugs of the Sun, which shift the Moon by up to two degrees.
		expect((Math.acos(dot) * 180) / Math.PI).toBeLessThan(3);
	});

	it('keeps moons outside their planet at both scales', () => {
		for (const body of SOLAR_SYSTEM.values()) {
			if (body.class !== 'moon' || !body.parent) continue;
			for (const scale of ['true', 'compressed'] as const)
				expect(sceneDistance(body, body.moonOrbit?.a ?? 0, scale), body.id).toBeGreaterThan(0);
		}
	});
});
