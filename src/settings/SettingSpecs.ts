import { GALAXIES, GALAXY_IDS } from '../data/galaxies';
import { STAGE_NAMES } from '../types';
import type { ActionSpec, SettingControl, SettingEffect, SettingKey, SettingSection, SettingSpec } from './SettingsTypes';

/**
 * One table for every setting. The settings page, validation and configuration import
 * are all derived from it, so a limit or description is never written twice.
 */
const spec = (
	key: SettingKey,
	name: string,
	desc: string,
	control: SettingControl,
	effect: SettingEffect = 'live',
	visible?: SettingSpec['visible'],
): SettingSpec => ({ key, name, desc, control, effect, visible });

const toggle: SettingControl = { type: 'toggle' };
const slider = (min: number, max: number, step: number, unit?: '%' | 'x' | 'K' | 'px'): SettingControl => ({
	type: 'slider',
	min,
	max,
	step,
	unit,
});
const number = (min: number, max: number): SettingControl => ({ type: 'number', min, max });
const choose = (options: Record<string, string>): SettingControl => ({ type: 'dropdown', options });
const level3 = choose({ low: 'Low', medium: 'Medium', high: 'High' });
const quality = choose({ low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' });

const autoProgression = spec(
	'autoProgression',
	'Automatic progression',
	'Let the vault decide whether you see a solar system, a galaxy or something larger. Turn off to choose the scale yourself.',
	toggle,
	'model',
);
const autoSync = spec(
	'autoSync',
	'Follow vault changes',
	'Update the universe when notes or folders are created, moved, renamed or deleted. When off, use "Rebuild universe index".',
	toggle,
);

const action = (id: ActionSpec['action'], name: string, desc: string): ActionSpec => ({ action: id, name, desc });

export const SETTING_SECTIONS: SettingSection[] = [
	{
		id: 'general',
		name: 'General',
		desc: 'Starting view, panels and labels',
		items: [
			spec('enabled', 'Enable Cosmos', 'When off, the view shows nothing and uses no processing power.', toggle),
			spec('view', 'View', 'Your vault as a universe, the real Solar System, or a black hole. The toolbar in Cosmos switches too.', choose({ universe: 'My universe', solar: 'The real Solar System', blackhole: 'Black hole' })),
			autoProgression,
			spec(
				'startingView',
				'Starting view',
				'What you see when Cosmos opens.',
				choose({ overview: 'The whole vault', recent: 'Most recently edited note', last: 'Where I left off' }),
			),
			spec(
				'cameraPosition',
				'Default camera position',
				'Angle used for the starting view and the home button.',
				choose({ cinematic: 'Low angle', above: 'From above', edge: 'Edge on' }),
			),
			autoSync,
			spec('openNotesIn', 'Open notes in', 'Where a note opens when you click its moon.', choose({ tab: 'New tab', split: 'Split beside Cosmos', same: 'This tab' })),
			spec('showInfoPanel', 'Information panel', 'Show details about the selected object.', toggle),
			spec('showLabels', 'Object labels', 'Show names next to objects. Choose which ones under "Labels and information".', toggle),
			spec('rememberCamera', 'Remember camera position', 'Store the camera when Cosmos closes, for use by "Where I left off".', toggle),
			action('resetSettings', 'Reset all settings', 'Restore every setting to its default. Your notes and the generated universe stay as they are.'),
		],
	},
	{
		id: 'generation',
		name: 'Universe generation',
		desc: 'When the universe grows and how it is arranged',
		items: [
			autoProgression,
			spec('manualStage', 'Scale', 'The scale to show while automatic progression is off.', choose(STAGE_NAMES), 'model', (s) => !s.autoProgression),
			spec('solarThreshold', 'Solar system threshold', 'Folders a single solar system can hold before a galaxy forms.', number(1, 200), 'model'),
			spec('galaxyThreshold', 'Galaxy threshold', 'Vault size a single galaxy can hold before more galaxies form.', number(2, 5000), 'model'),
			spec('galaxiesThreshold', 'Multiple galaxies threshold', 'Vault size a group of galaxies can hold before a universe forms.', number(3, 20000), 'model'),
			spec('universeThreshold', 'Universe threshold', 'Vault size one universe can hold before a multiverse forms.', number(4, 100000), 'model'),
			spec('multiverseCollections', 'Multiverse threshold', 'Large separate collections needed before a multiverse is worth showing.', number(2, 50), 'model'),
			spec('notesPerFolder', 'Notes that count as one folder', 'Vault size is the number of folders, plus one for every this many notes.', number(1, 10000), 'model'),
			spec('maxObjects', 'Maximum generated objects', 'Upper limit for the whole universe. The least recently edited notes are left out first.', number(100, 200000), 'model'),
			spec('planetsPerSystem', 'Folders per solar system', 'How many subfolders share a star as planets before they get stars of their own. 0 gives every folder its own star.', slider(0, 20, 1), 'model'),
			spec('planetDistribution', 'Planet distribution', 'Space between planetary orbits.', choose({ compact: 'Compact', natural: 'Natural', wide: 'Wide' }), 'model'),
			spec('moonDistribution', 'Moon distribution', 'How moons arrange themselves around a planet.', choose({ natural: 'Natural', flat: 'Flat disc', swarm: 'Swarm in all directions' }), 'model'),
			spec(
				'homeGalaxy',
				'Home galaxy',
				'The real galaxy your main galaxy is modeled on. Switching flies you out of one and into the other.',
				choose({ ...Object.fromEntries(GALAXY_IDS.map((id) => [id, `${GALAXIES[id].name}${GALAXIES[id].catalog === GALAXIES[id].name ? '' : `, ${GALAXIES[id].catalog}`}`])), natural: 'Invented, unique to this vault' }),
				'model',
			),
			spec(
				'galaxyStyle',
				'Other galaxies',
				'The kind of galaxies that form around the main one.',
				choose({ mixed: 'Natural mix', spiral: 'Spiral', barred: 'Barred spiral', elliptical: 'Elliptical', irregular: 'Irregular' }),
				'model',
			),
			spec(
				'generation',
				'Generation',
				'Deterministic: this vault looks the same on every device. Random: "Regenerate universe" gives you a new one.',
				choose({ deterministic: 'Deterministic', random: 'Random' }),
				'model',
			),
			action('regenerate', 'Regenerate universe', 'Build the universe again. With random generation, every object gets a new appearance and place.'),
		],
	},
	{
		id: 'appearance',
		name: 'Appearance',
		desc: 'Presets, planets, nebulae, galaxies and light',
		items: [
			spec(
				'preset',
				'Rendering preset',
				'Sets several appearance, stellar and performance settings at once. Changing one of them yourself switches to "Custom".',
				choose({ realistic: 'Realistic', cinematic: 'Cinematic', performance: 'Performance', custom: 'Custom' }),
			),
			spec('planetTextureQuality', 'Planet texture quality', 'Surface detail of planets close to the camera.', quality),
			spec('solarScale', 'Solar System scale', 'True scale keeps the real proportions of sizes and distances. Compressed moves the planets closer together and makes them larger.', choose({ true: 'True scale', compressed: 'Compressed' })),
			spec('planetModels', 'Folder planets', 'Give the first folders the faces of real planets, or invent every planet.', choose({ real: 'Real planets first', imagined: 'Invented' }), 'model'),
			spec('atmosphere', 'Atmospheres', 'Scatter sunlight in the air around planets that have an atmosphere.', toggle),
			spec('rings', 'Planetary rings', 'Show rings around planets that have them.', toggle),
			spec('orbitLines', 'Orbit lines', 'Draw thin lines along planetary orbits.', toggle),
			spec('starfield', 'Background starfield', 'Show distant stars behind everything.', toggle),
			spec('starDensity', 'Star density', 'Number of background stars.', slider(0.1, 2, 0.1, 'x')),
			spec('nebulaVisibility', 'Nebula visibility', 'Brightness of nebulae. 0 turns them off.', slider(0, 1.5, 0.05, '%')),
			spec('nebulaDensity', 'Nebula density', 'How many nebulae form and how thick their gas is.', slider(0.25, 2, 0.05, '%')),
			spec('nebulaDetail', 'Nebula detail', 'Fineness of filaments and dust inside nebulae.', level3),
			spec('nebulaColor', 'Nebula color intensity', 'From nearly gray to vivid. Around 80% resembles a calibrated photograph.', slider(0, 1.5, 0.05, '%')),
			spec('darkDust', 'Dark dust clouds', 'Strength of dust that blocks the light behind it, in nebulae and galaxies.', slider(0, 1.5, 0.05, '%')),
			spec('galaxyVisibility', 'Galaxy visibility', 'Brightness of galactic starlight, including the band across the sky.', slider(0, 1.5, 0.05, '%')),
			spec('bloom', 'Bloom', 'Soft glow around very bright objects.', slider(0, 1, 0.05, '%')),
			spec('ambient', 'Ambient light', 'Light on the night side of planets and moons.', slider(0, 1, 0.05, '%')),
			spec('colorTemperature', 'Color temperature', 'White balance of the picture. Lower is warmer, higher is cooler.', slider(4000, 10000, 100, 'K')),
			spec('exposure', 'Exposure', 'Overall brightness.', slider(0.4, 2, 0.05, '%')),
		],
	},
	{
		id: 'stellar',
		name: 'Stellar effects',
		desc: 'Flares, prominences, ejections and coronae',
		items: [
			spec('stellarActivity', 'Stellar activity', 'Scales the activity of every star. Quiet stars stay calmer than active ones.', slider(0, 2, 0.1, '%')),
			spec('flares', 'Solar flares', 'Sudden local brightenings on the surface.', toggle),
			spec('flareFrequency', 'Flare frequency', 'How often flares happen.', slider(0.1, 4, 0.1, 'x'), 'live', (s) => s.flares),
			spec('flareIntensity', 'Flare intensity', 'How bright flares get.', slider(0.2, 2, 0.1, '%'), 'live', (s) => s.flares),
			spec('cmes', 'Coronal mass ejections', 'Clouds of plasma that leave the star and dissolve in space.', toggle),
			spec('cmeFrequency', 'Ejection frequency', 'How often ejections happen.', slider(0.1, 4, 0.1, 'x'), 'live', (s) => s.cmes),
			spec('prominences', 'Prominences', 'Arches of plasma held above the surface by magnetic fields.', toggle),
			spec('surfaceDetail', 'Surface detail', 'Fineness of the granulation on stars.', level3),
			spec('coronaDetail', 'Corona detail', 'Fineness of the outer atmosphere and its loops.', level3),
			spec('volumetricQuality', 'Volumetric quality', 'Samples taken through nebulae, ejections and galaxies. Higher is smoother and slower.', level3),
		],
	},
	{
		id: 'camera',
		name: 'Camera and navigation',
		desc: 'Speed, limits and keyboard',
		items: [
			spec('sensitivity', 'Camera sensitivity', 'How far the view turns when you drag.', slider(0.2, 3, 0.1, 'x')),
			spec('zoomSpeed', 'Zoom speed', 'How far each step of the wheel takes you.', slider(0.2, 3, 0.1, 'x')),
			spec('moveSpeed', 'Movement speed', 'Speed of panning and keyboard movement.', slider(0.2, 3, 0.1, 'x')),
			spec('smoothTransitions', 'Smooth transitions', 'Fly between objects. When off, the camera cuts to its destination.', toggle),
			spec('defaultZoom', 'Default zoom', 'Distance of the starting view. Higher is further away.', slider(0.5, 2, 0.1, 'x')),
			spec('invertCamera', 'Invert camera', 'Reverse the direction of dragging.', toggle),
			spec('limitCamera', 'Limit camera movement', 'Keep the camera from flipping over the poles or drifting away from the scene.', toggle),
			spec('navigationHistory', 'Navigation history', 'Remember where you have been, for the back and forward buttons.', toggle),
			spec('keyboard', 'Keyboard controls', 'Arrow keys turn, W A S D move, + and - zoom, H goes home, / searches, space pauses.', toggle),
			action('resetCamera', 'Reset camera', 'Return open Cosmos views to the starting position and forget the stored one.'),
		],
	},
	{
		id: 'simulation',
		name: 'Simulation',
		desc: 'Orbits, rotation and motion',
		items: [
			spec('orbits', 'Orbital movement', 'Let planets and moons travel along their orbits.', toggle),
			spec('speed', 'Simulation speed', 'Speed of all movement in the universe.', slider(0.1, 10, 0.1, 'x')),
			spec('planetRotation', 'Planet rotation', 'Let planets turn around their axis.', toggle),
			spec('moonRotation', 'Moon rotation', 'Let moons turn around their axis.', toggle),
			spec('stellarRotation', 'Stellar rotation', 'Let stars turn around their axis.', toggle),
			spec('galacticRotation', 'Galactic rotation', 'Let galaxies turn slowly.', toggle),
			spec('nebulaMotion', 'Nebula movement', 'Let the gas in nebulae drift.', toggle),
			spec('inclination', 'Orbital inclination', 'How far orbits tilt away from a common plane.', slider(0, 3, 0.1, 'x'), 'model'),
			spec('pauseWhenInactive', 'Pause when inactive', 'Stop all movement while you work in another pane.', toggle),
			spec('reducedMotion', 'Reduced motion', 'Stops ambient movement and eruptions, and replaces camera flights with cuts.', choose({ system: 'Follow system', on: 'On', off: 'Off' })),
		],
	},
	{
		id: 'performance',
		name: 'Performance',
		desc: 'Quality, limits and frame rate',
		items: [
			spec('renderQuality', 'Rendering quality', 'Resolution of the picture. Ultra uses every pixel of high-density displays.', quality),
			spec('autoPerformance', 'Automatic optimization', 'Lower the resolution for a while when frames take too long.', toggle),
			spec('disableExpensive', 'Disable expensive effects', 'Replace volumetric nebulae and coronae with cheap versions, and turn off ejections and bloom.', toggle),
			spec('maxVisible', 'Maximum visible objects', 'Moons drawn at the same time. The nearest ones are kept.', number(100, 50000)),
			spec('levelOfDetail', 'Level of detail', 'How soon distant objects become simpler.', choose({ aggressive: 'Early', balanced: 'Balanced', detailed: 'Late' })),
			spec('galaxyStarDensity', 'Galaxy star density', 'Unresolved stars that give galaxies their grain. They do not stand for notes.', slider(0, 2, 0.1, 'x')),
			spec('shadows', 'Shadows', 'Basic: rings and planets. Full: also eclipses by moons and the shadows of clouds.', choose({ off: 'Off', basic: 'Basic', full: 'Full' })),
			spec('textureResolution', 'Texture resolution', 'Largest texture that may be created, in pixels.', choose({ '1024': '1024', '2048': '2048', '4096': '4096' })),
			spec('frameLimit', 'Frame rate limit', 'Lower limits save energy.', choose({ '30': '30', '60': '60', '120': '120', '0': 'Display refresh rate' })),
			spec('pauseWhenHidden', 'Pause rendering when hidden', 'Use no graphics power while Cosmos is in a background tab.', toggle),
		],
	},
	{
		id: 'connections',
		name: 'Connections',
		desc: 'Strings between linked notes and folders',
		items: [
			spec('connections', 'Show connections', 'Draw a string between notes that link to each other, and between the folders they are in.', toggle),
			spec('connectionStrength', 'Brightness', 'How strongly the strings shine.', slider(0.2, 3, 0.1, '%')),
			spec('connectionPin', 'Keep lit after selection', 'Strings of the selected object stay lit until you select something else.', toggle),
			spec('connectionLimit', 'Maximum resting strings', 'The strongest connections are drawn while you point at nothing. Pointing at an object always shows all of its own.', number(0, 20000)),
		],
	},
	{
		id: 'labels',
		name: 'Labels and information',
		desc: 'Names, details and panel position',
		items: [
			spec('labelPlanets', 'Planet names', 'Name folders that appear as planets.', toggle),
			spec('labelMoons', 'Moon names', 'Name notes that orbit a planet.', toggle),
			spec('labelFolders', 'Folder names', 'Name folders that appear as stars, galaxies or universes.', toggle),
			spec('labelFiles', 'File names', 'Name notes that orbit a star directly.', toggle),
			spec('showDistances', 'Distances', 'Show how far away labeled objects are.', toggle),
			spec('labelDistance', 'Label visibility distance', 'How far away an object can be and still show its name.', slider(0.2, 4, 0.1, 'x')),
			spec('infoOnHover', 'Details on hover', 'Show a short description under the pointer.', toggle),
			spec('infoOnSelect', 'Details on selection', 'Open the information panel when you select an object.', toggle),
			spec('panelPosition', 'Panel position', 'Side of the view where the information panel appears.', choose({ right: 'Right', left: 'Left', bottom: 'Bottom' })),
		],
	},
	{
		id: 'data',
		name: 'Data and synchronization',
		desc: 'Which files are included and how changes arrive',
		items: [
			autoSync,
			spec('syncInterval', 'Update delay', 'Milliseconds to collect changes before applying them together.', slider(100, 5000, 100)),
			spec('includedFolders', 'Only include folders', 'One path per line. Leave empty to include the whole vault.', { type: 'folders' }, 'scan'),
			spec('excludedFolders', 'Exclude folders', 'One path per line, for example "Templates" or "Archive/2020".', { type: 'folders' }, 'scan'),
			spec('markdownOnly', 'Exclude non-Markdown files', 'When off, canvases and bases also become moons.', toggle, 'scan'),
			spec('includeAttachments', 'Include attachments', 'Images, documents and other files become moons too.', toggle, 'scan', (s) => !s.markdownOnly),
			spec('includeHidden', 'Include hidden folders', 'Folders whose name starts with a dot. The configuration folder, .git and .trash are always left out.', toggle, 'scan'),
			action('rebuildIndex', 'Rebuild universe index', 'Read the vault structure again. Objects keep their identity.'),
			action('resetData', 'Reset universe data', 'Forget every object identity and generate the universe from scratch. Your notes are not touched.'),
		],
	},
	{
		id: 'advanced',
		name: 'Advanced',
		desc: 'Diagnostics, cache and configuration files',
		items: [
			spec('showStage', 'Progression stage', 'Show the current stage in the toolbar.', toggle),
			spec('showCounts', 'Object counts', 'Show the number of objects of each kind.', toggle),
			spec('showStats', 'Rendering statistics', 'Show frame rate, draw calls and memory use.', toggle),
			spec('debug', 'Debug mode', 'Write details about scans, generation and scene changes to the developer console.', toggle),
			action('clearCache', 'Clear cache', 'Release generated textures and forget the stored camera. They are created again when needed.'),
			action('export', 'Export configuration', 'Save these settings to a file. It contains no notes and no note names, except folders you listed under "Data and synchronization".'),
			action('import', 'Import configuration', 'Load settings from an exported file. Values outside the allowed range are ignored.'),
		],
	},
];

export const isAction = (item: SettingSpec | ActionSpec): item is ActionSpec => 'action' in item;

export const SETTING_SPECS: ReadonlyMap<SettingKey, SettingSpec> = new Map(
	SETTING_SECTIONS.flatMap((section) => section.items)
		.filter((item): item is SettingSpec => !isAction(item))
		.map((item) => [item.key, item]),
);
