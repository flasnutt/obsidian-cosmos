import { DEFAULT_SETTINGS, PRESETS } from './DefaultSettings';
import { SETTING_SPECS } from './SettingSpecs';
import type { CosmosSettings, SettingEffect, SettingKey } from './SettingsTypes';

export type SettingsListener = (changed: ReadonlySet<SettingKey>, effects: ReadonlySet<SettingEffect>) => void;

/** Returns a valid value for the setting, or `undefined` if the input makes no sense for it. */
export function sanitize(key: SettingKey, value: unknown): CosmosSettings[SettingKey] | undefined {
	const control = SETTING_SPECS.get(key)?.control;
	if (!control) return undefined;
	switch (control.type) {
		case 'toggle':
			return typeof value === 'boolean' ? value : undefined;
		case 'slider':
		case 'number': {
			if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
			const inRange = value >= control.min && value <= control.max;
			return inRange ? (control.type === 'number' ? Math.round(value) : value) : undefined;
		}
		case 'dropdown':
			return typeof value === 'string' && Object.hasOwn(control.options, value) ? (value as CosmosSettings['preset']) : undefined;
		case 'folders': {
			const lines = typeof value === 'string' ? value.split('\n') : Array.isArray(value) ? value : undefined;
			return lines
				?.filter((line): line is string => typeof line === 'string')
				.map((line) => line.trim().replaceAll('\\', '/').replace(/^\/+|\/+$/g, ''))
				.filter((line) => line.length > 0);
		}
	}
}

/** The single owner of the configuration. Everything else reads `current` and listens for changes. */
export class SettingsManager {
	readonly current: CosmosSettings = structuredClone(DEFAULT_SETTINGS) as CosmosSettings;
	private readonly listeners = new Set<SettingsListener>();

	constructor(private readonly persist: (settings: CosmosSettings) => Promise<void>) {}

	/** Fills the current settings from stored data, keeping defaults where the data is missing or invalid. */
	load(stored: unknown): void {
		this.assign(stored);
	}

	onChange(listener: SettingsListener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	async set<K extends SettingKey>(key: K, value: CosmosSettings[K]): Promise<void> {
		await this.update({ [key]: value } as Partial<CosmosSettings>);
	}

	async update(values: Partial<CosmosSettings>): Promise<void> {
		const next = { ...values };
		if (next.preset && next.preset !== 'custom') Object.assign(next, PRESETS[next.preset]);
		else if (!next.preset && Object.keys(next).some((key) => key in PRESETS.realistic)) next.preset = 'custom';
		await this.commit(this.assign(next));
	}

	async reset(): Promise<void> {
		await this.commit(this.assign(structuredClone(DEFAULT_SETTINGS)));
	}

	export(): string {
		return JSON.stringify({ plugin: 'obsidian-cosmos', format: 1, settings: this.current }, null, 2);
	}

	/** Returns how many settings were taken over. Throws if the text is not an exported configuration. */
	async import(text: string): Promise<number> {
		const data: unknown = JSON.parse(text);
		if (typeof data !== 'object' || data === null || !('plugin' in data) || data.plugin !== 'obsidian-cosmos' || !('settings' in data))
			throw new Error('This file is not an Obsidian Cosmos configuration.');
		const changed = this.assign(data.settings);
		await this.commit(changed);
		return changed.size;
	}

	private assign(values: unknown): Set<SettingKey> {
		const changed = new Set<SettingKey>();
		if (typeof values !== 'object' || values === null) return changed;
		const target = this.current as unknown as Record<string, unknown>;
		for (const [name, raw] of Object.entries(values)) {
			const key = name as SettingKey;
			// Not shown in the settings page; written by "Regenerate universe".
			const value = key === 'randomSeed' && typeof raw === 'number' && Number.isFinite(raw) ? raw : sanitize(key, raw);
			if (value === undefined || JSON.stringify(value) === JSON.stringify(target[key])) continue;
			target[key] = value;
			changed.add(key);
		}
		return changed;
	}

	private async commit(changed: Set<SettingKey>): Promise<void> {
		if (changed.size === 0) return;
		await this.persist(this.current);
		const effects = new Set<SettingEffect>([...changed].map((key) => SETTING_SPECS.get(key)?.effect ?? 'model'));
		for (const listener of this.listeners) listener(changed, effects);
	}
}
