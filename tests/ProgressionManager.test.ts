import { describe, expect, it } from 'vitest';
import { decideStage, type VaultMetrics } from '../src/core/ProgressionManager';
import { DEFAULT_SETTINGS } from '../src/settings/DefaultSettings';
import type { CosmosSettings } from '../src/settings/SettingsTypes';

const settings = (values: Partial<CosmosSettings> = {}): CosmosSettings => ({ ...(DEFAULT_SETTINGS as CosmosSettings), ...values });
const divided = { galaxies: 9, clusters: 9, universes: 9 };
const metrics = (folders: number, notes = 0, groups = divided): VaultMetrics => ({ folders, notes, groups });
const stageOf = (m: VaultMetrics, s = settings()): string => decideStage(m, s).stage;

describe('decideStage', () => {
	it('follows the default thresholds', () => {
		expect([0, 10, 11, 60, 61, 300, 301, 1200, 1201].map((n) => stageOf(metrics(n)))).toEqual([
			'solar', 'solar', 'galaxy', 'galaxy', 'galaxies', 'galaxies', 'universe', 'universe', 'multiverse',
		]);
	});

	it('lets notes contribute once the first system is full', () => {
		expect(stageOf(metrics(10, 100000))).toBe('solar');
		expect(stageOf(metrics(30, 50 * 40))).toBe('galaxies');
	});

	it('does not force a larger stage on an undivided vault', () => {
		const flat = metrics(5000, 0, { galaxies: 1, clusters: 1, universes: 1 });
		expect(stageOf(flat)).toBe('galaxy');
		expect(decideStage(flat, settings()).reason).toMatch(/too few/);
		expect(stageOf(metrics(5000, 0, { galaxies: 9, clusters: 3, universes: 1 }))).toBe('universe');
	});

	it('uses configured thresholds, even when they are out of order', () => {
		expect(stageOf(metrics(3), settings({ solarThreshold: 2 }))).toBe('galaxy');
		expect(stageOf(metrics(100), settings({ galaxyThreshold: 200, galaxiesThreshold: 50 }))).toBe('galaxy');
		expect(stageOf(metrics(5000), settings({ multiverseCollections: 20 }))).toBe('universe');
	});

	it('respects a manual choice', () => {
		expect(stageOf(metrics(1), settings({ autoProgression: false, manualStage: 'multiverse' }))).toBe('multiverse');
	});

	it('says when the next stage begins', () => {
		expect(decideStage(metrics(5), settings()).nextAt).toBe(11);
		expect(decideStage(metrics(40), settings()).nextAt).toBe(61);
		expect(decideStage(metrics(9000), settings()).nextAt).toBeNull();
	});
});
