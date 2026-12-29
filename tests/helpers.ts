import { ObjectRegistry } from '../src/core/ObjectRegistry';
import { generateUniverse } from '../src/core/UniverseGenerator';
import { VaultIndex, type RawEntry, type ScanRules } from '../src/core/VaultScanner';
import { DEFAULT_SETTINGS } from '../src/settings/DefaultSettings';
import type { CosmosSettings } from '../src/settings/SettingsTypes';
import type { CosmosModel } from '../src/types';

export const RULES: ScanRules = {
	excludedFolders: [],
	includedFolders: [],
	markdownOnly: true,
	includeAttachments: false,
	includeHidden: false,
};

export const file = (path: string, size = 1000, ctime = path.length, mtime = 1000): RawEntry => ({ path, isFolder: false, size, ctime, mtime });
export const folder = (path: string): RawEntry => ({ path, isFolder: true, size: 0, ctime: 0, mtime: 0 });

export function indexOf(entries: RawEntry[], rules: Partial<ScanRules> = {}): VaultIndex {
	const index = new VaultIndex('Vault', { ...RULES, ...rules });
	for (const entry of entries) index.add(entry);
	return index;
}

/** An invented vault: `tops` main folders with `subs` subfolders and `notes` notes in every folder. */
export function inventVault(tops: number, subs: number, notes: number): RawEntry[] {
	const entries: RawEntry[] = [];
	const fill = (path: string): void => {
		entries.push(folder(path));
		for (let i = 0; i < notes; i++) entries.push(file(`${path}/Note ${i}.md`, 200 + i * 371, entries.length));
	};
	for (let t = 0; t < tops; t++) {
		fill(`Area ${t}`);
		for (let s = 0; s < subs; s++) fill(`Area ${t}/Topic ${s}`);
	}
	return entries;
}

export function generate(index: VaultIndex, settings: Partial<CosmosSettings> = {}, registry = new ObjectRegistry()): CosmosModel {
	registry.reconcile(index);
	return generateUniverse(index, registry, { ...(DEFAULT_SETTINGS as CosmosSettings), ...settings });
}
