import type { FileEntry, FileKind, FolderEntry } from '../types';
import { ROOT, baseName, isInside, parentPath } from '../utils/Helpers';

/** What the scanner needs to know about a file or folder. Contents are never read. */
export interface RawEntry {
	path: string;
	isFolder: boolean;
	size: number;
	ctime: number;
	mtime: number;
}

export interface VaultSource {
	/** Everything the vault already knows about; cheap to iterate. */
	entries(): Iterable<RawEntry>;
	/** Folders starting with a dot, which have to be listed from disk. */
	hiddenEntries(): AsyncIterable<RawEntry>;
}

export interface ScanRules {
	excludedFolders: readonly string[];
	includedFolders: readonly string[];
	markdownOnly: boolean;
	includeAttachments: boolean;
	includeHidden: boolean;
}

const NOTE = /\.md$/i;
const DOCUMENT = /\.(canvas|base)$/i;

const fileKind = (path: string): FileKind => (NOTE.test(path) ? 'note' : DOCUMENT.test(path) ? 'document' : 'attachment');
const isHidden = (path: string): boolean => path.split('/').some((part) => part.length > 1 && part.startsWith('.'));

/** The structure of the vault after applying the user's rules. Changes are applied one path at a time. */
export class VaultIndex {
	readonly files = new Map<string, FileEntry>();
	readonly folders = new Map<string, FolderEntry>();

	constructor(
		readonly vaultName: string,
		readonly rules: ScanRules,
	) {
		this.folders.set(ROOT, { path: ROOT, name: vaultName, parent: null, hidden: false });
	}

	/** Adds or refreshes an entry. Returns whether the index changed. */
	add(entry: RawEntry): boolean {
		const { path } = entry;
		if (path === ROOT || path === '' || !this.accepts(entry)) return false;
		const hidden = isHidden(path);
		const parent = parentPath(path);
		if (entry.isFolder) {
			if (this.folders.has(path)) return false;
			this.ensureFolder(parent);
			this.folders.set(path, { path, name: baseName(path), parent, hidden });
			return true;
		}
		const known = this.files.get(path);
		if (known && known.size === entry.size && known.mtime === entry.mtime) return false;
		this.ensureFolder(parent);
		this.files.set(path, {
			path,
			name: baseName(path),
			parent,
			kind: fileKind(path),
			size: entry.size,
			ctime: entry.ctime,
			mtime: entry.mtime,
			hidden,
		});
		return true;
	}

	/** Removes a file, or a folder with everything in it. */
	remove(path: string): boolean {
		if (path === ROOT) return false;
		if (this.files.delete(path)) return true;
		if (!this.folders.has(path)) return false;
		for (const key of this.folders.keys()) if (isInside(key, path)) this.folders.delete(key);
		for (const key of this.files.keys()) if (isInside(key, path)) this.files.delete(key);
		return true;
	}

	/** Moves an entry and its contents. Parts that are no longer included at the new place disappear. */
	rename(from: string, to: string): boolean {
		const file = this.files.get(from);
		if (file) {
			this.files.delete(from);
			this.add({ ...file, path: to, isFolder: false });
			return true;
		}
		if (!this.folders.has(from)) return false;
		const move = (path: string): string => to + path.slice(from.length);
		const folders = [...this.folders.keys()].filter((path) => isInside(path, from));
		const files = [...this.files.values()].filter((entry) => isInside(entry.path, from));
		this.remove(from);
		for (const path of folders) this.add({ path: move(path), isFolder: true, size: 0, ctime: 0, mtime: 0 });
		for (const entry of files) this.add({ ...entry, path: move(entry.path), isFolder: false });
		return true;
	}

	private ensureFolder(path: string): void {
		if (this.folders.has(path)) return;
		const parent = parentPath(path);
		this.ensureFolder(parent);
		this.folders.set(path, { path, name: baseName(path), parent, hidden: isHidden(path) });
	}

	private accepts({ path, isFolder }: RawEntry): boolean {
		const { excludedFolders, includedFolders, markdownOnly, includeAttachments, includeHidden } = this.rules;
		if (!includeHidden && isHidden(path)) return false;
		if (excludedFolders.some((folder) => isInside(path, folder))) return false;
		if (includedFolders.length > 0) {
			const wanted = includedFolders.some((folder) => isInside(path, folder) || (isFolder && isInside(folder, path)));
			if (!wanted) return false;
		}
		if (isFolder) return true;
		const kind = fileKind(path);
		return kind === 'note' || (!markdownOnly && (kind === 'document' || includeAttachments));
	}
}

const BATCH = 2000;

/** Reads the vault structure in slices so that Obsidian stays responsive. */
export async function scanVault(
	source: VaultSource,
	vaultName: string,
	rules: ScanRules,
	pause: () => Promise<void>,
): Promise<VaultIndex> {
	const index = new VaultIndex(vaultName, rules);
	let count = 0;
	for (const entry of source.entries()) {
		index.add(entry);
		if (++count % BATCH === 0) await pause();
	}
	if (rules.includeHidden) {
		for await (const entry of source.hiddenEntries()) {
			index.add(entry);
			if (++count % BATCH === 0) await pause();
		}
	}
	return index;
}
