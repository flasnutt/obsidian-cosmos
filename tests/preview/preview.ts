import './obsidian-stub';
import { LinkGraph } from '../../src/core/LinkGraph';
import { ObjectRegistry } from '../../src/core/ObjectRegistry';
import { generateUniverse } from '../../src/core/UniverseGenerator';
import { VaultIndex } from '../../src/core/VaultScanner';
import { DEFAULT_SETTINGS } from '../../src/settings/DefaultSettings';
import type { CosmosSettings, SettingKey } from '../../src/settings/SettingsTypes';
import { CosmosShell } from '../../src/ui/CosmosShell';

/** Invented vaults of different sizes: ?vault=small|medium|large|huge|vast and any setting, as in ?speed=3 */
const query = new URLSearchParams(location.search);
const settings = structuredClone(DEFAULT_SETTINGS) as CosmosSettings;
for (const [key, raw] of query) {
	if (!(key in settings)) continue;
	const kind = typeof settings[key as SettingKey];
	Object.assign(settings, { [key]: kind === 'number' ? Number(raw) : kind === 'boolean' ? raw === 'true' : raw });
}

const AREAS = ['Projects', 'Journal', 'Reading', 'Physics', 'Garden', 'Recipes', 'Travel', 'Music', 'People', 'Archive', 'Languages', 'History', 'Woodworking', 'Finance', 'Health', 'Philosophy', 'Teaching', 'Photography', 'Mathematics', 'Letters', 'Film', 'Maps', 'Biology', 'Architecture', 'Sailing'];
const TOPICS = ['Ideas', 'Sources', 'Drafts', 'Questions', 'Methods', 'Reviews', 'Plans', 'Meetings', 'Sketches', 'Glossary', 'Experiments', 'Quotes', 'Field notes', 'Index', 'Open threads', 'References', 'Summaries', 'Lists', 'Outlines', 'Timeline', 'Tools', 'Lessons', 'Interviews', 'Essays'];
const SIZES = { small: [9, 0, 7], medium: [9, 4, 6], large: [14, 12, 4], huge: [25, 22, 3], vast: [18, 24, 2] } as const;
const name = (query.get('vault') ?? 'small') as keyof typeof SIZES;
const [tops, subs, notes] = SIZES[name];
const index = new VaultIndex('Field Notes', { excludedFolders: [], includedFolders: [], markdownOnly: true, includeAttachments: false, includeHidden: false });
const DAY = 86400000;
let n = 0;
const fill = (path: string, count: number): void => {
	index.add({ path, isFolder: true, size: 0, ctime: 0, mtime: 0 });
	for (let i = 0; i < count; i++) {
		n++;
		index.add({ path: `${path}/${TOPICS[(i * 7 + n) % TOPICS.length]} ${i + 1}.md`, isFolder: false, size: 200 + ((n * 7919) % 14000), ctime: n, mtime: Date.now() - ((n * 104729) % 700) * DAY });
	}
};
for (const part of name === 'vast' ? ['Work', 'Study', 'Life'] : [''])
	for (let t = 0; t < tops; t++) {
		const area = [part, AREAS[t % AREAS.length]].filter(Boolean).join('/');
		fill(area, t === 3 ? notes * 4 : (t * 5) % (notes * 2 + 1));
		for (let s = 0; s < subs; s++) fill(`${area}/${TOPICS[s % TOPICS.length]}`, (t * 3 + s * 5) % (notes * 2 + 1));
	}

const registry = new ObjectRegistry();
const generate = () => {
	registry.reconcile(index);
	return generateUniverse(index, registry, settings);
};
const shell = new CosmosShell(document.getElementById('app') as HTMLElement, {
	settings,
	index: () => index,
	openFile: (path) => console.info('open', path),
	revealFolder: (path) => console.info('reveal', path),
	openSettings: () => console.info('settings'),
	log: (...details) => console.info(...details),
	setView: (view) => Object.assign(settings, { view }),
});
shell.setModel(generate(), null, settings.view === 'solar' ? 'sol' : settings.view === 'blackhole' ? 'blackhole' : null);
// Invented links: neighbours in a folder know each other, and some notes reach across folders.
const files = [...index.files.keys()];
const links: Record<string, Record<string, number>> = {};
files.forEach((file, i) => {
	const row: Record<string, number> = (links[file] = {});
	for (const step of [1, 7 + (i % 5), 31 + (i * 13) % 97]) {
		const other = files[(i + step) % files.length];
		if (other && (i * step) % 5 < 2) row[other] = 1 + ((i + step) % 3);
	}
});
shell.setLinks(new LinkGraph(links));
Object.assign(window, {
	cosmos: {
		shell, settings, index, registry,
		regenerate: () => shell.setModel(generate()),
		set: (key: SettingKey, value: unknown) => { Object.assign(settings, { [key]: value }); shell.settingsChanged(new Set([key])); },
		go: (path: string, mode: 'look' | 'enter' = 'look') => shell.navigation.goTo(generate().byPath.get(path) ?? path, mode),
	},
});
