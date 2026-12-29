import { STAGES, type Stage } from '../types';
import type { CosmosSettings } from '../settings/SettingsTypes';

export interface VaultMetrics {
	folders: number;
	notes: number;
	/** Separate groups the vault would split into at each larger stage. */
	groups: { galaxies: number; clusters: number; universes: number };
}

export type ProgressionSettings = Pick<
	CosmosSettings,
	| 'autoProgression'
	| 'manualStage'
	| 'solarThreshold'
	| 'galaxyThreshold'
	| 'galaxiesThreshold'
	| 'universeThreshold'
	| 'multiverseCollections'
	| 'notesPerFolder'
>;

export interface Progression {
	stage: Stage;
	reason: string;
	size: number;
	/** Vault size at which the next stage becomes possible, if there is one. */
	nextAt: number | null;
}

/** Folders, plus a share for notes, so a vault with few but full folders grows too. */
export const vaultSize = (metrics: Pick<VaultMetrics, 'folders' | 'notes'>, notesPerFolder: number): number =>
	metrics.folders + Math.floor(metrics.notes / Math.max(1, notesPerFolder));

export function decideStage(metrics: VaultMetrics, settings: ProgressionSettings): Progression {
	const size = vaultSize(metrics, settings.notesPerFolder);
	// Each threshold may be set freely; a later stage never starts before an earlier one ends.
	const limits = [settings.solarThreshold, settings.galaxyThreshold, settings.galaxiesThreshold, settings.universeThreshold];
	for (let i = 1; i < limits.length; i++) limits[i] = Math.max(limits[i] ?? 0, limits[i - 1] ?? 0);

	if (!settings.autoProgression)
		return { stage: settings.manualStage, reason: 'Chosen in the settings', size, nextAt: null };
	if (metrics.folders <= settings.solarThreshold)
		return { stage: 'solar', reason: `${metrics.folders} of ${settings.solarThreshold} folders`, size, nextAt: settings.solarThreshold + 1 };

	let level = 1;
	while (level < 4 && size > (limits[level] ?? Infinity)) level++;

	// Large but undivided vaults stay at the stage their structure can fill.
	const enough: Record<Stage, boolean> = {
		solar: true,
		galaxy: true,
		galaxies: metrics.groups.galaxies >= 2,
		universe: metrics.groups.galaxies >= 4 && metrics.groups.clusters >= 2,
		multiverse: metrics.groups.universes >= settings.multiverseCollections,
	};
	const wanted = level;
	while (level > 1 && !enough[STAGES[level] as Stage]) level--;

	const stage = STAGES[level] as Stage;
	const limit = limits[level];
	return {
		stage,
		size,
		nextAt: level < 4 && limit !== undefined ? limit + 1 : null,
		reason: level < wanted ? `Vault size ${size}, but too few separate folder groups for a larger scale` : `Vault size ${size}`,
	};
}
