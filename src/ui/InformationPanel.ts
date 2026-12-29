import { setIcon } from 'obsidian';
import { displayName, KIND_NAMES } from '../navigation/SearchController';
import type { CosmosSettings } from '../settings/SettingsTypes';
import type { CosmosNode, FileEntry, GalaxyNode, SystemNode } from '../types';
import { formatBytes, formatDate, plural } from '../utils/Helpers';

export interface FolderDetails {
	notesHere: number;
	notesTotal: number;
	subfolders: number;
	modified: number;
}

export interface PanelEvents {
	open: (path: string) => void;
	reveal: (path: string) => void;
	enter: (node: CosmosNode) => void;
	go: (node: CosmosNode) => void;
	close: () => void;
	file: (path: string) => FileEntry | undefined;
	folder: (path: string) => FolderDetails | undefined;
}

const LISTED = 60;

/** Details of the selected object. */
export class InformationPanel {
	private readonly element: HTMLElement;
	node: CosmosNode | null = null;

	constructor(
		parent: HTMLElement,
		private readonly settings: Readonly<CosmosSettings>,
		private readonly events: PanelEvents,
	) {
		this.element = parent.createDiv({ cls: 'cosmos-panel cosmos-info', attr: { role: 'region', 'aria-label': 'Object details' } });
		this.element.hide();
	}

	hide(): void {
		this.node = null;
		this.element.hide();
	}

	show(node: CosmosNode): void {
		if (!this.settings.showInfoPanel || !this.settings.infoOnSelect) return;
		this.node = node;
		const { element, events } = this;
		element.empty();
		element.show();
		element.dataset.side = this.settings.panelPosition;

		const header = element.createDiv({ cls: 'cosmos-info-header' });
		const titles = header.createDiv({ cls: 'cosmos-info-titles' });
		titles.createDiv({ cls: 'cosmos-info-kind', text: describe(node) });
		titles.createDiv({ cls: 'cosmos-info-title', text: displayName(node) });
		const close = header.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Close' } });
		setIcon(close, 'x');
		close.addEventListener('click', () => events.close());

		const facts = element.createEl('dl', { cls: 'cosmos-facts' });
		const fact = (name: string, value: string | null | undefined): void => {
			if (!value) return;
			facts.createEl('dt', { text: name });
			facts.createEl('dd', { text: value });
		};
		if (node.source.type === 'file') this.fileFacts(node.source.path, fact);
		else this.groupFacts(node, fact);

		const actions = element.createDiv({ cls: 'cosmos-info-actions' });
		if (node.source.type === 'file') {
			const { path } = node.source;
			actions.createEl('button', { cls: 'mod-cta', text: 'Open note' }).addEventListener('click', () => events.open(path));
		} else if (node.kind === 'system' || node.kind === 'galaxy' || node.kind === 'universe') {
			actions.createEl('button', { cls: 'mod-cta', text: `Explore ${node.kind === 'system' ? 'solar system' : node.kind}` }).addEventListener('click', () => events.enter(node));
		}
		if (node.source.type === 'folder' && node.source.path !== '/') {
			const { path } = node.source;
			actions.createEl('button', { text: 'Show in file explorer' }).addEventListener('click', () => events.reveal(path));
		}
		this.contents(node);
	}

	private fileFacts(path: string, fact: (name: string, value: string | null | undefined) => void): void {
		const file = this.events.file(path);
		if (!file) return;
		fact('File', file.name);
		fact('Folder', file.parent === '/' ? 'Vault root' : file.parent);
		fact('Size', formatBytes(file.size));
		fact('Created', file.ctime > 0 ? formatDate(file.ctime) : null);
		fact('Modified', file.mtime > 0 ? formatDate(file.mtime) : null);
	}

	private groupFacts(node: CosmosNode, fact: (name: string, value: string | null | undefined) => void): void {
		if (node.source.type === 'folder') {
			const details = this.events.folder(node.source.path);
			if (details) {
				fact('Notes', details.notesTotal === details.notesHere ? String(details.notesHere) : `${details.notesHere} here, ${details.notesTotal} with subfolders`);
				fact('Subfolders', String(details.subfolders));
				fact('Modified', details.modified > 0 ? formatDate(details.modified) : null);
			}
		} else {
			fact('Folders', node.folderCount.toLocaleString());
			fact('Notes', node.noteCount.toLocaleString());
			fact('Modified', node.mtime > 0 ? formatDate(node.mtime) : null);
		}
		if (node.kind === 'system') {
			fact('Stellar class', `${node.traits.spectralClass}, ${Math.round(node.traits.temperature / 10) * 10} K`);
			fact('Activity', sentence(node.traits.activity));
			fact('Orbiting', orbiting(node));
		}
		if (node.kind === 'galaxy') {
			fact('Type', galaxyType(node));
			fact('Solar systems', node.children.length.toLocaleString());
		}
		if (node.kind === 'cluster' || node.kind === 'universe') fact('Galaxies', countGalaxies(node).toLocaleString());
	}

	private contents(node: CosmosNode): void {
		if (node.children.length === 0) return;
		const list = this.element.createDiv({ cls: 'cosmos-info-list' });
		for (const child of node.children.slice(0, LISTED)) {
			const row = list.createEl('button', { cls: 'cosmos-info-row' });
			row.createSpan({ cls: 'cosmos-info-row-name', text: displayName(child) });
			row.createSpan({ cls: 'cosmos-info-row-detail', text: child.source.type === 'file' ? '' : plural(child.noteCount, 'note') });
			row.addEventListener('click', () => this.events.go(child));
		}
		if (node.children.length > LISTED) list.createDiv({ cls: 'cosmos-info-more', text: `${(node.children.length - LISTED).toLocaleString()} more` });
	}
}

const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

function describe(node: CosmosNode): string {
	if (node.source.type === 'file') return node.parent?.kind === 'planet' ? 'Moon' : node.kind === 'planet' ? 'Planet, a single note' : 'Minor planet';
	return KIND_NAMES[node.kind];
}

function orbiting(node: SystemNode): string {
	const planets = node.children.filter((child) => child.kind === 'planet').length;
	const moons = node.children.reduce((sum, child) => sum + child.children.length, 0);
	const minor = node.children.length - planets;
	return [plural(planets, 'planet'), moons > 0 && plural(moons, 'moon'), minor > 0 && plural(minor, 'minor planet')].filter(Boolean).join(', ');
}

function galaxyType({ traits }: GalaxyNode): string {
	const names = { spiral: 'Spiral', barred: 'Barred spiral', elliptical: 'Elliptical', lenticular: 'Lenticular', irregular: 'Irregular' };
	return traits.type === 'spiral' ? `${names.spiral}, ${traits.arms} arms` : names[traits.type];
}

function countGalaxies(node: CosmosNode): number {
	return node.kind === 'galaxy' ? 1 : node.children.reduce((sum, child) => sum + countGalaxies(child), 0);
}
