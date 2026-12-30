import { ItemView, Notice, type WorkspaceLeaf } from 'obsidian';
import { BLACK_HOLE, SOL } from '../core/Places';
import type CosmosPlugin from '../main';
import type { SettingKey } from '../settings/SettingsTypes';
import type { CosmosModel } from '../types';
import { CosmosShell } from './CosmosShell';

/** Must equal the plugin id: Obsidian refuses to start a plugin whose view type is already taken. */
export const VIEW_TYPE = 'cosmos-universe';

/** The Obsidian tab that holds a universe. */
export class CosmosView extends ItemView {
	shell: CosmosShell | null = null;
	private observer: IntersectionObserver | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: CosmosPlugin,
	) {
		super(leaf);
		this.icon = 'orbit';
		// Opening a note must not replace the universe unless the user asks for it.
		this.navigation = false;
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Cosmos';
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		try {
			this.shell = new CosmosShell(this.contentEl.createDiv(), {
				settings: this.plugin.settings.current,
				index: () => this.plugin.index,
				openFile: (path) => void this.plugin.openFile(path, this.leaf),
				revealFolder: (path) => this.plugin.revealFolder(path),
				openSettings: () => this.plugin.openSettings(),
				setView: (view) => void this.plugin.settings.set('view', view),
				log: (...details) => this.plugin.log(...details),
			});
		} catch (error) {
			console.error('3D Cosmos could not start', error);
			this.contentEl.empty();
			this.contentEl.createDiv({ cls: 'cosmos-failure', text: 'Cosmos needs WebGL 2, which is not available. Check that hardware acceleration is on in Obsidian under Appearance.' });
			return;
		}
		const { shell } = this;
		// Reports hidden tabs, collapsed sidebars and minimised windows alike.
		this.observer = new IntersectionObserver((entries) => shell.engine.setVisible(entries.some((entry) => entry.isIntersecting)));
		this.observer.observe(this.contentEl);
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => shell.engine.setActive(leaf === this.leaf)));
		// Obsidian waits for this method while it restores the workspace, and reading the vault
		// waits for the workspace. Awaiting it here would block both.
		void this.fill(shell);
	}

	private async fill(shell: CosmosShell): Promise<void> {
		const model = await this.plugin.ready();
		if (this.shell !== shell) return;
		if (!model) return;
		const { view, startingView } = this.plugin.settings.current;
		shell.setModel(model, this.plugin.startingPoint(model), view === 'solar' ? SOL : view === 'blackhole' ? BLACK_HOLE : null);
		shell.setLinks(this.plugin.links());
		if (startingView === 'recent' && view === 'universe') this.goToRecent(model);
	}

	private goToRecent(model: CosmosModel): void {
		let newest: { id: string; mtime: number } | null = null;
		for (const node of model.byId.values()) if (node.source.type === 'file' && node.mtime > (newest?.mtime ?? 0)) newest = node;
		if (newest) this.shell?.navigation.goTo(newest.id);
		else new Notice('There are no notes to visit yet.');
	}

	modelChanged(model: CosmosModel): void {
		this.shell?.setModel(model);
	}

	settingsChanged(changed: ReadonlySet<SettingKey>): void {
		this.shell?.settingsChanged(changed);
	}

	async onClose(): Promise<void> {
		this.observer?.disconnect();
		this.observer = null;
		const point = this.shell?.engine.viewpoint;
		this.shell?.dispose();
		this.shell = null;
		if (point) await this.plugin.rememberViewpoint(point);
	}
}
