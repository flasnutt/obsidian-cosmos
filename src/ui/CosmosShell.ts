import { CosmosEngine, type Viewpoint } from '../core/CosmosEngine';
import type { VaultIndex } from '../core/VaultScanner';
import { NavigationController } from '../navigation/NavigationController';
import { ObjectInteraction } from '../navigation/ObjectInteraction';
import { KIND_NAMES, SearchController, displayName } from '../navigation/SearchController';
import type { CosmosSettings, SettingKey } from '../settings/SettingsTypes';
import { STAGE_NAMES, isSceneNode, type BodyKind, type CosmosModel, type CosmosNode } from '../types';
import { isInside, plural } from '../utils/Helpers';
import { InformationPanel, type FolderDetails } from './InformationPanel';
import { LabelLayer } from './LabelLayer';
import { SearchPanel } from './SearchPanel';
import { Toolbar } from './Toolbar';

export interface ShellHost {
	settings: Readonly<CosmosSettings>;
	index: () => VaultIndex | null;
	openFile: (path: string) => void;
	revealFolder: (path: string) => void;
	openSettings: () => void;
	log: (...details: unknown[]) => void;
}

/** The complete interface around the engine. Used by the Obsidian view and by the browser preview. */
export class CosmosShell {
	readonly engine: CosmosEngine;
	readonly navigation: NavigationController;
	private readonly interaction: ObjectInteraction;
	private readonly labels: LabelLayer;
	private readonly info: InformationPanel;
	private readonly toolbar: Toolbar;
	private readonly searchPanel: SearchPanel;
	private readonly search = new SearchController();
	private readonly tooltip: HTMLElement;
	private readonly stats: HTMLElement;
	private readonly message: HTMLElement;
	private model: CosmosModel | null = null;
	private hovered: CosmosNode | null = null;
	private statsAge = 0;

	constructor(
		private readonly root: HTMLElement,
		private readonly host: ShellHost,
	) {
		root.addClass('cosmos-root');
		root.tabIndex = 0;
		const { settings } = host;
		this.engine = new CosmosEngine(root, settings, {
			frame: (dt) => this.frame(dt),
			sceneChanged: () => this.refreshToolbar(),
			zoomedThrough: (direction) => (direction === 'in' ? this.navigation.down() : this.navigation.up()),
			log: host.log,
		});
		this.navigation = new NavigationController(this.engine, settings);
		this.interaction = new ObjectInteraction(this.engine, settings, {
			click: (node) => this.click(node),
			doubleClick: (node) => this.doubleClick(node),
			hover: (node, x, y) => this.hover(node, x, y),
		});
		this.labels = new LabelLayer(root, this.engine, settings);
		this.toolbar = new Toolbar(root, {
			back: () => this.navigation.back(),
			forward: () => this.navigation.forward(),
			up: () => this.navigation.up(),
			home: () => this.navigation.home(),
			search: () => (this.searchPanel.open ? this.searchPanel.hide() : this.searchPanel.show()),
			pause: () => {
				this.engine.paused = !this.engine.paused;
				this.refreshToolbar();
			},
			settings: host.openSettings,
			go: (node) => this.navigation.goTo(node.id, 'enter'),
		});
		this.info = new InformationPanel(root, settings, {
			open: host.openFile,
			reveal: host.revealFolder,
			enter: (node) => this.navigation.goTo(node.id, 'enter'),
			go: (node) => this.visit(node),
			close: () => this.info.hide(),
			file: (path) => host.index()?.files.get(path),
			folder: (path) => folderDetails(host.index(), path),
		});
		this.searchPanel = new SearchPanel(
			root,
			this.search,
			(node) => this.visit(node),
			() => root.focus({ preventScroll: true }),
		);
		this.tooltip = root.createDiv({ cls: 'cosmos-tooltip' });
		this.stats = root.createDiv({ cls: 'cosmos-stats' });
		this.message = root.createDiv({ cls: 'cosmos-message' });
		this.navigation.onSearch = () => this.searchPanel.show();
		this.navigation.onEscape = () => this.escape();
		this.navigation.onHistory = () => this.refreshToolbar();
		root.addEventListener('keydown', (event) => {
			if (event.target !== root && event.target !== this.engine.canvas) return;
			if (this.navigation.keyDown(event)) {
				event.preventDefault();
				this.refreshToolbar();
			}
		});
		root.addEventListener('keyup', (event) => this.navigation.keyUp(event));
		root.addEventListener('blur', () => this.navigation.releaseKeys());
		this.engine.canvas.addEventListener('pointerdown', () => root.focus({ preventScroll: true }));
		this.refreshMessage();
	}

	setModel(model: CosmosModel, start?: Viewpoint | null): void {
		this.model = model;
		this.navigation.model = model;
		this.search.setModel(model);
		this.engine.setModel(model, start);
		const { node } = this.info;
		if (node) {
			const current = model.byId.get(node.id);
			if (current) this.info.show(current);
			else this.info.hide();
		}
		this.refreshToolbar();
		this.refreshMessage();
	}

	settingsChanged(changed: ReadonlySet<SettingKey>): void {
		this.engine.settingsChanged(changed);
		const { settings } = this.host;
		if (!settings.showInfoPanel || !settings.infoOnSelect) this.info.hide();
		else if (this.info.node) this.info.show(this.info.node);
		this.stats.toggle(settings.showStats);
		this.refreshToolbar();
		this.refreshMessage();
	}

	dispose(): void {
		this.interaction.dispose();
		this.engine.dispose();
		this.root.empty();
		this.root.removeClass('cosmos-root');
	}

	private refreshMessage(): void {
		const off = !this.host.settings.enabled;
		this.message.toggle(off || !this.model);
		this.message.setText(off ? 'Obsidian Cosmos is turned off in its settings.' : 'Reading the vault');
		this.root.toggleClass('is-off', off);
	}

	private refreshToolbar(): void {
		const { settings } = this.host;
		const { model, engine } = this;
		const trail: CosmosNode[] = [];
		for (let at: CosmosNode | null = engine.scene; at; at = at.parent) if (isSceneNode(at)) trail.unshift(at);
		this.toolbar.update({
			canGoBack: this.navigation.canGoBack,
			canGoForward: this.navigation.canGoForward,
			canGoUp: this.navigation.canGoUp,
			paused: engine.paused,
			stage: settings.showStage && model ? STAGE_NAMES[model.stage] : null,
			counts: settings.showCounts && model ? countText(model) : null,
			trail,
		});
	}

	// --- Interaction -------------------------------------------------------------------

	private click(node: CosmosNode | null): void {
		if (!node) {
			this.info.hide();
			return;
		}
		this.info.show(node);
		if (node.source.type === 'file') this.host.openFile(node.source.path);
		else this.navigation.goTo(node.id);
	}

	private doubleClick(node: CosmosNode | null): void {
		if (!node) return;
		this.info.show(node);
		// A second double-click on something that can be entered goes inside.
		const again = this.engine.focusId === node.id && isSceneNode(node);
		this.navigation.goTo(node.id, again && node.id !== this.engine.scene?.id ? 'enter' : 'look');
	}

	private visit(node: CosmosNode): void {
		this.info.show(node);
		this.navigation.goTo(node.id, node.id === this.model?.root.id ? 'enter' : 'look');
	}

	private escape(): void {
		if (this.searchPanel.open) this.searchPanel.hide();
		else if (this.info.node) this.info.hide();
		else this.engine.focus(null);
	}

	private hover(node: CosmosNode | null, x: number, y: number): void {
		const { canvas } = this.engine;
		canvas.toggleClass('is-pointing', node !== null);
		const show = node !== null && this.host.settings.infoOnHover;
		this.tooltip.toggleClass('is-visible', show);
		if (!show) {
			this.hovered = null;
			return;
		}
		if (node !== this.hovered) {
			this.hovered = node;
			this.tooltip.empty();
			this.tooltip.createDiv({ cls: 'cosmos-tooltip-title', text: displayName(node) });
			this.tooltip.createDiv({ cls: 'cosmos-tooltip-detail', text: node.source.type === 'file' ? 'Click to open' : `${KIND_NAMES[node.kind]} · ${plural(node.noteCount, 'note')}` });
		}
		const flip = x > canvas.clientWidth - 240;
		this.tooltip.style.transform = `translate(${flip ? x - 14 : x + 14}px, ${y + 16}px)${flip ? ' translateX(-100%)' : ''}`;
	}

	private frame(dt: number): void {
		this.navigation.update(dt);
		this.labels.update(dt);
		if (!this.host.settings.showStats) return;
		this.statsAge += dt;
		if (this.statsAge < 0.5) return;
		this.statsAge = 0;
		const { fps, calls, triangles, textures, geometries, drawn, resolution, pending } = this.engine.stats;
		this.stats.setText(
			`${fps.toFixed(0)} fps   ${resolution}\n${drawn} objects   ${calls} draw calls\n${(triangles / 1000).toFixed(0)}k triangles\n${textures} textures   ${geometries} geometries${pending ? `\n${pending} textures being painted` : ''}`,
		);
	}
}

export function folderDetails(index: VaultIndex | null, path: string): FolderDetails | undefined {
	if (!index?.folders.has(path)) return undefined;
	const details: FolderDetails = { notesHere: 0, notesTotal: 0, subfolders: 0, modified: 0 };
	for (const file of index.files.values()) {
		if (!isInside(file.path, path)) continue;
		if (file.kind === 'note') {
			details.notesTotal++;
			if (file.parent === path) details.notesHere++;
		}
		details.modified = Math.max(details.modified, file.mtime);
	}
	for (const folder of index.folders.values()) if (folder.parent === path) details.subfolders++;
	return details;
}

function countText(model: CosmosModel): string {
	const names: [BodyKind, string][] = [
		['universe', 'universe'],
		['galaxy', 'galaxy'],
		['system', 'star'],
		['planet', 'planet'],
		['moon', 'moon'],
	];
	const parts = names.filter(([kind]) => model.counts[kind] > 0).map(([kind, name]) => plural(model.counts[kind], name, name === 'galaxy' ? 'galaxies' : `${name}s`));
	if (model.omitted > 0) parts.push(`${model.omitted.toLocaleString()} left out`);
	return parts.join(', ');
}
