import { TFile, TFolder, normalizePath, type EventRef, type TAbstractFile, type Vault } from 'obsidian';
import { baseName } from '../utils/Helpers';
import type { RawEntry, VaultSource } from './VaultScanner';

const describe = (item: TAbstractFile): RawEntry =>
	item instanceof TFile
		? { path: item.path, isFolder: false, size: item.stat.size, ctime: item.stat.ctime, mtime: item.stat.mtime }
		: { path: item.path, isFolder: true, size: 0, ctime: 0, mtime: 0 };

/** Reads the structure of a vault through Obsidian's API. File contents are never opened. */
export class ObsidianVaultSource implements VaultSource {
	constructor(private readonly vault: Vault) {}

	*entries(): Iterable<RawEntry> {
		for (const item of this.vault.getAllLoadedFiles()) if (item instanceof TFile || item instanceof TFolder) yield describe(item);
	}

	/** Obsidian does not index folders starting with a dot, so they are listed from disk. */
	async *hiddenEntries(): AsyncIterable<RawEntry> {
		const skip = new Set([normalizePath(this.vault.configDir), '.git', '.trash']);
		const { adapter } = this.vault;
		const queue = [...this.vault.getAllLoadedFiles().filter((item) => item instanceof TFolder).map((item) => item.path)];
		const hidden = (path: string): boolean => path.split('/').some((part) => part.startsWith('.'));
		while (queue.length > 0) {
			const folder = queue.shift() as string;
			const { files, folders } = await adapter.list(folder).catch(() => ({ files: [] as string[], folders: [] as string[] }));
			for (const path of folders) {
				if (skip.has(path) || skip.has(baseName(path)) || !hidden(path)) continue;
				yield { path, isFolder: true, size: 0, ctime: 0, mtime: 0 };
				queue.push(path);
			}
			if (!hidden(folder)) continue;
			for (const path of files) {
				const stat = await adapter.stat(path);
				if (stat) yield { path, isFolder: false, size: stat.size, ctime: stat.ctime, mtime: stat.mtime };
			}
		}
	}
}

export type VaultChange = { type: 'add'; entry: RawEntry } | { type: 'remove'; path: string } | { type: 'rename'; from: string; to: string };

/** Collects vault events and passes them on in order, a batch at a time. */
export class VaultWatcher {
	private queue: VaultChange[] = [];
	private timer = 0;
	private readonly refs: EventRef[];

	constructor(
		private readonly vault: Vault,
		private readonly delay: () => number,
		private readonly apply: (changes: VaultChange[]) => void,
	) {
		this.refs = [
			vault.on('create', (item) => this.push({ type: 'add', entry: describe(item) })),
			vault.on('modify', (item) => this.push({ type: 'add', entry: describe(item) })),
			vault.on('delete', (item) => this.push({ type: 'remove', path: item.path })),
			vault.on('rename', (item, from) => this.push({ type: 'rename', from, to: item.path })),
		];
	}

	private push(change: VaultChange): void {
		this.queue.push(change);
		if (this.timer !== 0) return;
		this.timer = window.setTimeout(() => this.flush(), this.delay());
	}

	private flush(): void {
		this.timer = 0;
		const changes = this.queue;
		this.queue = [];
		if (changes.length > 0) this.apply(changes);
	}

	stop(): void {
		window.clearTimeout(this.timer);
		this.queue = [];
		for (const ref of this.refs) this.vault.offref(ref);
	}
}
