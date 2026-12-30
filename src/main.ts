import { Notice, Plugin, TFile, TFolder, type WorkspaceLeaf } from 'obsidian';
import type { Viewpoint } from './core/CosmosEngine';
import { LinkGraph } from './core/LinkGraph';
import { ObjectRegistry } from './core/ObjectRegistry';
import { generateUniverse } from './core/UniverseGenerator';
import { scanVault, type ScanRules, type VaultIndex } from './core/VaultScanner';
import { ObsidianVaultSource, VaultWatcher, type VaultChange } from './core/VaultWatcher';
import { SettingsManager } from './settings/SettingsManager';
import { CosmosSettingTab } from './settings/SettingsTab';
import type { SettingEffect, SettingKey } from './settings/SettingsTypes';
import type { CosmosModel } from './types';
import { CosmosView, VIEW_TYPE } from './ui/CosmosView';
import { yieldToUi } from './utils/Helpers';

interface StoredData {
	settings?: unknown;
	viewpoint?: Viewpoint | null;
}

/** Identities can grow large, so they live in their own file next to the settings. */
const REGISTRY_FILE = 'universe.json';

/**
 * Connects the vault, the settings and the views. The vault is only ever read; the plugin
 * writes nothing but its own two files in its own folder.
 */
export default class CosmosPlugin extends Plugin {
	readonly settings = new SettingsManager(() => this.store());
	index: VaultIndex | null = null;
	private model: CosmosModel | null = null;
	private viewpoint: Viewpoint | null = null;
	private readonly registry = new ObjectRegistry();
	private watcher: VaultWatcher | null = null;
	private scanning: Promise<CosmosModel | null> | null = null;
	private registryTimer = 0;
	private unloaded = false;

	override async onload(): Promise<void> {
		const data = (await this.loadData()) as StoredData | null;
		this.settings.load(data?.settings);
		this.viewpoint = data?.viewpoint ?? null;
		this.registry.load(await this.readRegistry());

		this.registerView(VIEW_TYPE, (leaf) => new CosmosView(leaf, this));
		this.addRibbonIcon('orbit', 'Open Cosmos', () => void this.openView());
		this.addCommand({ id: 'open', name: 'Open universe', callback: () => void this.openView() });
		this.addCommand({
			id: 'show-active-note',
			name: 'Show active note in the universe',
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file) return false;
				if (!checking) void this.showFile(file);
				return true;
			},
		});
		for (const [id, name, view] of [
			['show-universe', 'Show my universe', 'universe'],
			['show-solar-system', 'Show the real Solar System', 'solar'],
			['show-black-hole', 'Show the black hole', 'blackhole'],
		] as const) {
			this.addCommand({ id, name, callback: () => void this.settings.set('view', view).then(() => this.openView()) });
		}
		this.addCommand({ id: 'rebuild-index', name: 'Rebuild universe index', callback: () => void this.rescan() });
		this.addSettingTab(new CosmosSettingTab(this.app, this));
		this.register(this.settings.onChange((changed, effects) => this.settingsChanged(changed, effects)));
		// Obsidian reports when its link index is up to date.
		this.registerEvent(this.app.metadataCache.on('resolved', () => this.linksChangedSoon()));
		this.app.workspace.onLayoutReady(() => this.watch());
	}

	override onunload(): void {
		this.unloaded = true;
		this.watcher?.stop();
		window.clearTimeout(this.linkTimer);
		if (this.registryTimer !== 0) {
			window.clearTimeout(this.registryTimer);
			void this.writeRegistry();
		}
	}

	log(...details: unknown[]): void {
		if (this.settings.current.debug) console.debug('[Cosmos]', ...details);
	}

	// --- Views --------------------------------------------------------------------------

	private get views(): CosmosView[] {
		return this.app.workspace.getLeavesOfType(VIEW_TYPE).flatMap(({ view }) => (view instanceof CosmosView ? [view] : []));
	}

	async openView(): Promise<CosmosView | null> {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | undefined = workspace.getLeavesOfType(VIEW_TYPE)[0];
		if (!leaf) {
			leaf = workspace.getLeaf('tab');
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await workspace.revealLeaf(leaf);
		return leaf.view instanceof CosmosView ? leaf.view : null;
	}

	private async showFile(file: TFile): Promise<void> {
		const view = await this.openView();
		const model = await this.ready();
		const id = model?.byPath.get(file.path);
		if (id) view?.shell?.navigation.goTo(id);
		else new Notice('This file is not part of the universe. Check which files are included in the Cosmos settings.');
	}

	async openFile(path: string, from: WorkspaceLeaf): Promise<void> {
		const { workspace, vault } = this.app;
		const file = vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) {
			new Notice('Obsidian cannot open files in hidden folders.');
			return;
		}
		const place = this.settings.current.openNotesIn;
		if (place === 'same') await from.openFile(file);
		else if (place === 'tab') await workspace.getLeaf('tab').openFile(file);
		else {
			// Reuse the note beside the universe instead of splitting again and again.
			const beside = workspace.getLeavesOfType('markdown').find((leaf) => leaf.getRoot() === from.getRoot() && leaf.parent !== from.parent);
			await (beside ?? workspace.createLeafBySplit(from, 'vertical')).openFile(file);
		}
	}

	revealFolder(path: string): void {
		const folder = this.app.vault.getAbstractFileByPath(path);
		const explorer = this.app.workspace.getLeavesOfType('file-explorer')[0];
		if (!(folder instanceof TFolder) || !explorer) {
			new Notice('The file explorer is not available.');
			return;
		}
		void this.app.workspace.revealLeaf(explorer);
		const view = explorer.view as unknown as { revealInFolder?: (item: TFolder) => void };
		view.revealInFolder?.(folder);
	}

	openSettings(): void {
		// Not part of the typed API, but the way every plugin opens its own settings.
		const { setting } = this.app as unknown as { setting?: { open: () => void; openTabById: (id: string) => void } };
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}

	// --- Universe ------------------------------------------------------------------------

	/** The current universe. Reads the vault the first time it is needed. */
	async ready(): Promise<CosmosModel | null> {
		if (this.model) return this.model;
		if (!this.settings.current.enabled) return null;
		return this.scan();
	}

	private scan(): Promise<CosmosModel | null> {
		this.scanning ??= this.readVault().finally(() => (this.scanning = null));
		return this.scanning;
	}

	private async readVault(): Promise<CosmosModel | null> {
		const { current } = this.settings;
		await new Promise<void>((resolve) => this.app.workspace.onLayoutReady(resolve));
		const start = performance.now();
		const rules: ScanRules = {
			excludedFolders: [...current.excludedFolders],
			includedFolders: [...current.includedFolders],
			markdownOnly: current.markdownOnly,
			includeAttachments: current.includeAttachments,
			includeHidden: current.includeHidden,
		};
		const index = await scanVault(new ObsidianVaultSource(this.app.vault), this.app.vault.getName(), rules, yieldToUi);
		if (this.unloaded) return null;
		this.index = index;
		const model = this.generate();
		this.log(`scanned ${index.files.size} files and ${index.folders.size - 1} folders in ${(performance.now() - start).toFixed(0)} ms`);
		return model;
	}

	private generate(): CosmosModel | null {
		if (!this.index) return null;
		if (this.registry.reconcile(this.index)) this.saveRegistrySoon();
		const start = performance.now();
		this.model = generateUniverse(this.index, this.registry, this.settings.current);
		this.log(`generated ${this.model.byId.size} objects in ${(performance.now() - start).toFixed(0)} ms, stage ${this.model.stage} (${this.model.reason})`);
		return this.model;
	}

	private publish(): void {
		if (this.model) for (const view of this.views) view.modelChanged(this.model);
	}

	/** Reads the vault again. */
	async rescan(): Promise<void> {
		await this.scanning;
		await this.scan();
		this.publish();
	}

	async regenerate(): Promise<void> {
		if (this.settings.current.generation === 'random') {
			// The change of the seed triggers a new universe by itself.
			await this.settings.set('randomSeed', Math.floor(Math.random() * 2 ** 31));
		} else {
			await this.ready();
			this.generate();
			this.publish();
		}
	}

	async resetData(): Promise<void> {
		this.registry.clear();
		this.viewpoint = null;
		await this.rescan();
		await Promise.all([this.store(), this.writeRegistry()]);
	}

	/** Which notes link to each other, from Obsidian's own index. */
	links(): LinkGraph {
		return new LinkGraph(this.app.metadataCache.resolvedLinks);
	}

	private linkTimer = 0;
	private linksChangedSoon(): void {
		if (this.linkTimer !== 0 || !this.settings.current.autoSync) return;
		this.linkTimer = window.setTimeout(() => {
			this.linkTimer = 0;
			const { views } = this;
			if (views.length === 0) return;
			const links = this.links();
			for (const view of views) view.shell?.setLinks(links);
		}, Math.max(800, this.settings.current.syncInterval));
	}

	private settingsChanged(changed: ReadonlySet<SettingKey>, effects: ReadonlySet<SettingEffect>): void {
		this.log('settings', [...changed].join(', '));
		for (const view of this.views) view.settingsChanged(changed);
		if (changed.has('autoSync')) this.watch();
		const turnedOn = changed.has('enabled') && this.settings.current.enabled;
		if (effects.has('scan') || turnedOn || (changed.has('autoSync') && this.settings.current.autoSync)) {
			if (this.index || turnedOn) void this.rescan();
		} else if (effects.has('model') && this.index) {
			this.generate();
			this.publish();
		}
	}

	// --- Synchronization -------------------------------------------------------------------

	private watch(): void {
		this.watcher?.stop();
		this.watcher = null;
		if (this.unloaded || !this.settings.current.autoSync) return;
		this.watcher = new VaultWatcher(
			this.app.vault,
			() => this.settings.current.syncInterval,
			(changes) => this.applyChanges(changes),
		);
	}

	private applyChanges(changes: VaultChange[]): void {
		if (this.scanning) {
			// A scan in progress may already have passed the changed files.
			void this.scanning.then(() => this.applyChanges(changes));
			return;
		}
		const { index } = this;
		let changed = false;
		for (const change of changes) {
			if (change.type === 'rename') this.registry.rename(change.from, change.to);
			if (!index) continue;
			if (change.type === 'add') changed = index.add(change.entry) || changed;
			else if (change.type === 'remove') changed = index.remove(change.path) || changed;
			else {
				changed = index.rename(change.from, change.to) || changed;
				// The old place may have been excluded, in which case the entry is new to the universe.
				const item = this.app.vault.getAbstractFileByPath(change.to);
				if (item instanceof TFile) changed = index.add({ path: item.path, isFolder: false, size: item.stat.size, ctime: item.stat.ctime, mtime: item.stat.mtime }) || changed;
				else if (item instanceof TFolder) changed = index.add({ path: item.path, isFolder: true, size: 0, ctime: 0, mtime: 0 }) || changed;
			}
		}
		if (!index) {
			if (changes.some((change) => change.type === 'rename')) this.saveRegistrySoon();
			return;
		}
		if (!changed) return;
		this.log('vault changes', changes.length);
		this.saveRegistrySoon();
		this.generate();
		this.publish();
	}

	// --- Plugin data --------------------------------------------------------------------------

	startingPoint(model: CosmosModel): Viewpoint | null {
		const { startingView } = this.settings.current;
		return startingView === 'last' && this.viewpoint && model.byId.has(this.viewpoint.scene) ? this.viewpoint : null;
	}

	async rememberViewpoint(point: Viewpoint): Promise<void> {
		if (!this.settings.current.rememberCamera) return;
		this.viewpoint = point;
		await this.store();
	}

	async resetCamera(): Promise<void> {
		this.viewpoint = null;
		await this.store();
		for (const view of this.views) view.shell?.navigation.home();
	}

	async clearCache(): Promise<void> {
		this.viewpoint = null;
		await this.store();
		for (const view of this.views) view.shell?.engine.clearCache();
	}

	private store(): Promise<void> {
		const data: StoredData = { settings: this.settings.current, viewpoint: this.viewpoint };
		return this.saveData(data);
	}

	private get registryPath(): string {
		return `${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/${REGISTRY_FILE}`;
	}

	private async readRegistry(): Promise<unknown> {
		const { adapter } = this.app.vault;
		try {
			return (await adapter.exists(this.registryPath)) ? JSON.parse(await adapter.read(this.registryPath)) : null;
		} catch (error) {
			console.warn('3D Cosmos: stored identities could not be read and will be created again', error);
			return null;
		}
	}

	private saveRegistrySoon(): void {
		if (this.registryTimer !== 0) return;
		this.registryTimer = window.setTimeout(() => {
			this.registryTimer = 0;
			void this.writeRegistry();
		}, 3000);
	}

	private async writeRegistry(): Promise<void> {
		await this.app.vault.adapter.write(this.registryPath, JSON.stringify(this.registry.serialize()));
	}
}
