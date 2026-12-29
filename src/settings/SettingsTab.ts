import { Modal, Notice, PluginSettingTab, type App, type SettingDefinitionItem } from 'obsidian';
import type CosmosPlugin from '../main';
import { DEFAULT_SETTINGS } from './DefaultSettings';
import { SETTING_SECTIONS, SETTING_SPECS, isAction } from './SettingSpecs';
import { sanitize } from './SettingsManager';
import type { ActionId, ActionSpec, CosmosSettings, SettingKey, SettingSpec } from './SettingsTypes';

const UNITS = {
	'%': (value: number): string => `${Math.round(value * 100)}%`,
	x: (value: number): string => `${value.toFixed(1)}x`,
	K: (value: number): string => `${value} K`,
	px: (value: number): string => `${value} px`,
};

/** Settings pages, built from the table in SettingSpecs. */
export class CosmosSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private readonly cosmos: CosmosPlugin,
	) {
		super(app, cosmos);
		this.icon = 'orbit';
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		return SETTING_SECTIONS.map((section) => ({
			type: 'page' as const,
			id: section.id,
			name: section.name,
			desc: section.desc,
			items: section.items.map((item) => (isAction(item) ? this.actionRow(item) : this.settingRow(item))),
		}));
	}

	override getControlValue(key: string): unknown {
		const value = this.cosmos.settings.current[key as SettingKey];
		return Array.isArray(value) ? value.join('\n') : value;
	}

	override async setControlValue(key: string, value: unknown): Promise<void> {
		const valid = sanitize(key as SettingKey, value);
		if (valid === undefined) return;
		await this.cosmos.settings.update({ [key]: valid } as Partial<CosmosSettings>);
		// Presets change several values, and some rows depend on others.
		if (key === 'preset') this.update();
		else this.refreshDomState();
	}

	private settingRow({ key, name, desc, control, visible }: SettingSpec): SettingDefinitionItem {
		const base = { name, desc, visible: visible ? () => visible(this.cosmos.settings.current) : undefined };
		const defaultValue = DEFAULT_SETTINGS[key];
		switch (control.type) {
			case 'toggle':
				return { ...base, control: { type: 'toggle', key, defaultValue: defaultValue as boolean } };
			case 'dropdown':
				return { ...base, control: { type: 'dropdown', key, options: control.options, defaultValue: defaultValue as string } };
			case 'slider': {
				const { min, max, step, unit } = control;
				return { ...base, control: { type: 'slider', key, min, max, step, defaultValue: defaultValue as number, displayFormat: unit ? UNITS[unit] : (value) => value.toLocaleString() } };
			}
			case 'number': {
				const { min, max } = control;
				return {
					...base,
					control: {
						type: 'number',
						key,
						defaultValue: defaultValue as number,
						validate: (value) => (sanitize(key, value) === undefined ? `Enter a number from ${min.toLocaleString()} to ${max.toLocaleString()}.` : this.orderProblem(key, value)),
					},
				};
			}
			case 'folders':
				return { ...base, control: { type: 'textarea', key, placeholder: 'Folder/Subfolder' } };
		}
	}

	/** Thresholds may be set in any order while editing, but a later stage can never begin before an earlier one ends. */
	private orderProblem(key: SettingKey, value: number): string | undefined {
		const order: SettingKey[] = ['solarThreshold', 'galaxyThreshold', 'galaxiesThreshold', 'universeThreshold'];
		const at = order.indexOf(key);
		const before = order[at - 1];
		if (at < 1 || !before) return undefined;
		const lower = this.cosmos.settings.current[before] as number;
		return value < lower ? `Must be at least ${lower}, the value of "${SETTING_SPECS.get(before)?.name}".` : undefined;
	}

	private actionRow({ action, name, desc }: ActionSpec): SettingDefinitionItem {
		return { name, desc, action: () => void this.run(action) };
	}

	private async run(action: ActionId): Promise<void> {
		const { cosmos } = this;
		switch (action) {
			case 'resetSettings':
				if (!(await this.confirm('Reset all settings?', 'Every setting returns to its default. Your notes and the generated universe stay as they are.', 'Reset settings'))) return;
				await cosmos.settings.reset();
				this.update();
				new Notice('Cosmos settings reset');
				return;
			case 'resetData':
				if (!(await this.confirm('Reset universe data?', 'Object identities are forgotten and the universe is generated from scratch, so objects may look different and move. Your notes are not touched.', 'Reset data'))) return;
				await cosmos.resetData();
				new Notice('Universe data reset');
				return;
			case 'regenerate':
				await cosmos.regenerate();
				new Notice('Universe regenerated');
				return;
			case 'rebuildIndex':
				await cosmos.rescan();
				new Notice('Universe index rebuilt');
				return;
			case 'resetCamera':
				await cosmos.resetCamera();
				new Notice('Camera reset');
				return;
			case 'clearCache':
				if (!(await this.confirm('Clear the cache?', 'Generated textures and the stored camera are discarded. Your settings, universe and notes stay as they are.', 'Clear cache'))) return;
				await cosmos.clearCache();
				new Notice('Cosmos cache cleared');
				return;
			case 'export':
				this.export();
				return;
			case 'import':
				this.import();
		}
	}

	private confirm(title: string, text: string, button: string): Promise<boolean> {
		return new Promise((resolve) => new ConfirmModal(this.app, title, text, button, resolve).open());
	}

	private export(): void {
		const url = URL.createObjectURL(new Blob([this.cosmos.settings.export()], { type: 'application/json' }));
		const link = createEl('a', { href: url, attr: { download: 'obsidian-cosmos-settings.json' } });
		link.click();
		window.setTimeout(() => URL.revokeObjectURL(url), 10000);
	}

	private import(): void {
		const input = createEl('input', { type: 'file', attr: { accept: '.json,application/json' } });
		input.addEventListener('change', () => {
			const file = input.files?.[0];
			if (!file) return;
			void file
				.text()
				.then((text) => this.cosmos.settings.import(text))
				.then((count) => {
					this.update();
					new Notice(count === 0 ? 'These settings are already in use' : `${count} settings imported`);
				})
				.catch((error: unknown) => new Notice(error instanceof SyntaxError ? 'This file is not valid JSON.' : error instanceof Error ? error.message : 'The file could not be read.'));
		});
		input.click();
	}
}

class ConfirmModal extends Modal {
	private confirmed = false;

	constructor(
		app: App,
		title: string,
		text: string,
		button: string,
		private readonly answer: (confirmed: boolean) => void,
	) {
		super(app);
		this.setTitle(title);
		this.contentEl.createEl('p', { text });
		const buttons = this.modalEl.createDiv({ cls: 'modal-button-container' });
		buttons.createEl('button', { cls: 'mod-warning', text: button }).addEventListener('click', () => {
			this.confirmed = true;
			this.close();
		});
		buttons.createEl('button', { text: 'Cancel' }).addEventListener('click', () => this.close());
	}

	override onClose(): void {
		this.answer(this.confirmed);
	}
}
