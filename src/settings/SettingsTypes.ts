import type { GalaxyId } from '../data/galaxies';
import type { Stage } from '../types';

export type Level3 = 'low' | 'medium' | 'high';
export type Quality = Level3 | 'ultra';

export interface CosmosSettings {
	// General
	enabled: boolean;
	view: 'universe' | 'solar' | 'blackhole';
	startingView: 'overview' | 'recent' | 'last';
	cameraPosition: 'cinematic' | 'above' | 'edge';
	autoSync: boolean;
	showInfoPanel: boolean;
	showLabels: boolean;
	rememberCamera: boolean;
	openNotesIn: 'tab' | 'split' | 'same';

	// Universe generation
	autoProgression: boolean;
	manualStage: Stage;
	solarThreshold: number;
	galaxyThreshold: number;
	galaxiesThreshold: number;
	universeThreshold: number;
	multiverseCollections: number;
	notesPerFolder: number;
	maxObjects: number;
	planetsPerSystem: number;
	planetDistribution: 'compact' | 'natural' | 'wide';
	moonDistribution: 'natural' | 'flat' | 'swarm';
	galaxyStyle: 'mixed' | 'spiral' | 'barred' | 'elliptical' | 'irregular';
	homeGalaxy: 'natural' | GalaxyId;
	planetModels: 'real' | 'imagined';
	generation: 'deterministic' | 'random';
	randomSeed: number;

	// Appearance
	preset: 'realistic' | 'cinematic' | 'performance' | 'custom';
	planetTextureQuality: Quality;
	starDensity: number;
	nebulaVisibility: number;
	nebulaDensity: number;
	nebulaDetail: Level3;
	nebulaColor: number;
	darkDust: number;
	galaxyVisibility: number;
	atmosphere: boolean;
	rings: boolean;
	starfield: boolean;
	orbitLines: boolean;
	bloom: number;
	ambient: number;
	colorTemperature: number;
	exposure: number;

	// Stellar effects
	flares: boolean;
	flareFrequency: number;
	flareIntensity: number;
	cmes: boolean;
	cmeFrequency: number;
	prominences: boolean;
	coronaDetail: Level3;
	surfaceDetail: Level3;
	stellarActivity: number;
	volumetricQuality: Level3;

	// Camera and navigation
	sensitivity: number;
	zoomSpeed: number;
	moveSpeed: number;
	smoothTransitions: boolean;
	defaultZoom: number;
	invertCamera: boolean;
	limitCamera: boolean;
	navigationHistory: boolean;
	keyboard: boolean;

	// Simulation
	orbits: boolean;
	speed: number;
	planetRotation: boolean;
	moonRotation: boolean;
	stellarRotation: boolean;
	galacticRotation: boolean;
	nebulaMotion: boolean;
	inclination: number;
	pauseWhenInactive: boolean;
	reducedMotion: 'system' | 'on' | 'off';

	// Performance
	renderQuality: Quality;
	maxVisible: number;
	levelOfDetail: 'aggressive' | 'balanced' | 'detailed';
	galaxyStarDensity: number;
	shadows: 'off' | 'basic' | 'full';
	textureResolution: '1024' | '2048' | '4096';
	frameLimit: '30' | '60' | '120' | '0';
	autoPerformance: boolean;
	disableExpensive: boolean;
	pauseWhenHidden: boolean;

	// Connections
	connections: boolean;
	connectionStrength: number;
	connectionLimit: number;
	connectionPin: boolean;

	// Labels and information
	solarScale: 'true' | 'compressed';
	labelPlanets: boolean;
	labelMoons: boolean;
	labelFolders: boolean;
	labelFiles: boolean;
	showDistances: boolean;
	infoOnHover: boolean;
	infoOnSelect: boolean;
	labelDistance: number;
	panelPosition: 'right' | 'left' | 'bottom';

	// Data and synchronization
	syncInterval: number;
	excludedFolders: string[];
	includedFolders: string[];
	markdownOnly: boolean;
	includeHidden: boolean;
	includeAttachments: boolean;

	// Advanced
	debug: boolean;
	showStats: boolean;
	showCounts: boolean;
	showStage: boolean;
}

export type SettingKey = keyof CosmosSettings;

/**
 * What has to happen when a setting changes.
 * - `live`: the renderer or interface picks it up on the next frame
 * - `model`: the universe is generated again from the known vault contents
 * - `scan`: the vault is read again
 */
export type SettingEffect = 'live' | 'model' | 'scan';

export type SettingControl =
	| { type: 'toggle' }
	| { type: 'slider'; min: number; max: number; step: number; unit?: '%' | 'x' | 'K' | 'px' }
	| { type: 'number'; min: number; max: number }
	| { type: 'dropdown'; options: Record<string, string> }
	| { type: 'folders' };

export interface SettingSpec {
	key: SettingKey;
	name: string;
	desc: string;
	control: SettingControl;
	effect: SettingEffect;
	visible?: (settings: CosmosSettings) => boolean;
}

export type ActionId =
	| 'resetSettings'
	| 'regenerate'
	| 'resetCamera'
	| 'resetData'
	| 'rebuildIndex'
	| 'clearCache'
	| 'export'
	| 'import';

export interface ActionSpec {
	action: ActionId;
	name: string;
	desc: string;
}

export interface SettingSection {
	id: string;
	name: string;
	desc: string;
	items: (SettingSpec | ActionSpec)[];
}
