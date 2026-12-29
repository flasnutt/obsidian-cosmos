import { describe, expect, it } from 'vitest';
import { LIMITS, StellarActivity, flareLight, type ActivitySettings } from '../src/rendering/StellarActivity';
import type { ActivityProfile } from '../src/types';

const SETTINGS: ActivitySettings = { flares: true, flareFrequency: 1, cmes: true, cmeFrequency: 1, prominences: true, stellarActivity: 1, disableExpensive: false };

/** Watches a star for a while and counts new events. */
function watch(profile: ActivityProfile, minutes: number, settings: Partial<ActivitySettings> = {}, seed = 7) {
	const star = new StellarActivity(seed, profile);
	const seen = { flares: new Set<object>(), large: new Set<object>(), ejections: new Set<object>(), prominences: new Set<object>(), starts: [] as number[] };
	for (let t = 0; t < minutes * 60; t += 0.25) {
		star.update(0.25, { ...SETTINGS, ...settings });
		for (const flare of star.flares) {
			if (!seen.flares.has(flare)) seen.starts.push(t);
			seen.flares.add(flare);
			if (flare.class === 'large') seen.large.add(flare);
		}
		star.ejections.forEach((event) => seen.ejections.add(event));
		star.prominences.forEach((event) => seen.prominences.add(event));
		expect(star.flares.length).toBeLessThanOrEqual(LIMITS.flares);
		expect(star.ejections.length).toBeLessThanOrEqual(LIMITS.ejections);
		expect(star.prominences.length).toBeLessThanOrEqual(LIMITS.prominences);
	}
	return seen;
}

describe('StellarActivity', () => {
	it('makes active stars busier than quiet ones', () => {
		const [quiet, active, high] = (['quiet', 'active', 'highly active'] as const).map((profile) => watch(profile, 120));
		expect(active!.flares.size).toBeGreaterThan(quiet!.flares.size * 2);
		expect(high!.flares.size).toBeGreaterThan(active!.flares.size * 1.5);
		expect(high!.ejections.size).toBeGreaterThan(quiet!.ejections.size);
	});

	it('keeps large flares rare and never shows them on quiet stars', () => {
		expect(watch('quiet', 240).large.size).toBe(0);
		const { flares, large } = watch('highly active', 240);
		expect(large.size).toBeGreaterThan(0);
		expect(large.size / flares.size).toBeLessThan(0.15);
	});

	it('spaces events irregularly', () => {
		const { starts } = watch('active', 240);
		const gaps = starts.slice(1).map((t, i) => t - (starts[i] ?? 0));
		const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
		const spread = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
		expect(spread / mean).toBeGreaterThan(0.6);
	});

	it('obeys its switches', () => {
		const off = watch('highly active', 60, { flares: false, cmes: false, prominences: false });
		expect([off.flares.size, off.ejections.size, off.prominences.size]).toEqual([0, 0, 0]);
		expect(watch('highly active', 60, { stellarActivity: 0 }).ejections.size).toBe(0);
		expect(watch('active', 120, { flareFrequency: 4 }).flares.size).toBeGreaterThan(watch('active', 120).flares.size * 2);
	});

	it('never lets two mass ejections overlap', () => {
		for (let seed = 0; seed < 12; seed++) {
			const star = new StellarActivity(seed, 'highly active');
			for (let t = 0; t < 1800; t += 0.5) {
				star.update(0.5, { ...SETTINGS, cmeFrequency: 4, stellarActivity: 2 });
				const [a, b] = star.ejections;
				if (a && b) expect(a.direction.reduce((sum, value, i) => sum + value * (b.direction[i] ?? 0), 0)).toBeLessThan(0.2);
			}
		}
	});

	it('lets flares rise fast and fade slowly', () => {
		const at = (age: number): number => flareLight({ age, life: 10, peak: 1 });
		expect(at(0)).toBe(0);
		expect(at(1)).toBeGreaterThan(0.85);
		expect(at(5)).toBeLessThan(at(2));
		expect(at(10)).toBe(0);
	});
});
