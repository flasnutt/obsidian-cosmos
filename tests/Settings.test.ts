import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings/DefaultSettings';
import { SETTING_SPECS } from '../src/settings/SettingSpecs';
import { SettingsManager, sanitize } from '../src/settings/SettingsManager';
import type { SettingKey } from '../src/settings/SettingsTypes';

const manager = (): SettingsManager => new SettingsManager(() => Promise.resolve());

describe('settings', () => {
	it('describes every setting and accepts every default', () => {
		for (const key of Object.keys(DEFAULT_SETTINGS) as SettingKey[]) {
			if (key === 'randomSeed') continue;
			expect(SETTING_SPECS.has(key), key).toBe(true);
			expect(sanitize(key, DEFAULT_SETTINGS[key]), key).toEqual(DEFAULT_SETTINGS[key]);
		}
	});

	it('rejects values that are out of range or of the wrong type', () => {
		expect(sanitize('speed', 1000)).toBeUndefined();
		expect(sanitize('speed', '2')).toBeUndefined();
		expect(sanitize('frameLimit', '61')).toBeUndefined();
		expect(sanitize('frameLimit', 'constructor')).toBeUndefined();
		expect(sanitize('excludedFolders', ' /Templates/ \n\nA\\B')).toEqual(['Templates', 'A/B']);
	});

	it('applies presets and notices manual changes', async () => {
		const settings = manager();
		await settings.set('preset', 'performance');
		expect(settings.current.nebulaDetail).toBe('low');
		await settings.set('bloom', 0.9);
		expect(settings.current.preset).toBe('custom');
	});

	it('survives an export and import, and refuses foreign files', async () => {
		const a = manager();
		await a.update({ speed: 3, excludedFolders: ['X'] });
		const b = manager();
		expect(await b.import(a.export())).toBeGreaterThanOrEqual(2);
		expect(b.current).toEqual(a.current);
		await expect(b.import('{"settings":{}}')).rejects.toThrow();
		await b.import('{"plugin":"obsidian-cosmos","settings":{"speed":-5,"unknown":1}}');
		expect(b.current.speed).toBe(3);
	});
});
