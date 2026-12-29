import { hashString } from '../utils/MathUtils';
import { isInside } from '../utils/Helpers';
import type { VaultIndex } from './VaultScanner';

/**
 * Obsidian identifies files by path only. The registry gives every path a lasting identity
 * and moves that identity along when the path changes, so a renamed note stays the same moon.
 */
export interface IdentityRecord {
	id: string;
	/** Position in the order of discovery. Layouts depend on it, so new objects never push old ones around. */
	order: number;
	/** Creation time and size of files; used to recognise files moved while Obsidian was closed. */
	ctime: number;
	size: number;
}

interface StoredRegistry {
	version: 1;
	files: [string, IdentityRecord][];
	folders: [string, IdentityRecord][];
	retired?: { files: [string, IdentityRecord][]; folders: [string, IdentityRecord][] };
}

type RecordMap = Map<string, IdentityRecord>;

/** Identities of missing things to remember, per kind. */
const RETIRED_LIMIT = 5000;

export class ObjectRegistry {
	private files: RecordMap = new Map();
	private folders: RecordMap = new Map();
	private ids = new Set<string>();
	/** Excluded, deleted or moved out of sight. They get their identity back when they return. */
	private retired: { files: RecordMap; folders: RecordMap } = { files: new Map(), folders: new Map() };

	load(stored: unknown): void {
		this.clear();
		const data = stored as Partial<StoredRegistry> | null;
		if (data?.version !== 1 || !Array.isArray(data.files) || !Array.isArray(data.folders)) return;
		this.files = new Map(data.files);
		this.folders = new Map(data.folders);
		if (Array.isArray(data.retired?.files) && Array.isArray(data.retired.folders)) this.retired = { files: new Map(data.retired.files), folders: new Map(data.retired.folders) };
		for (const map of this.all) for (const record of map.values()) this.ids.add(record.id);
	}

	serialize(): StoredRegistry {
		return { version: 1, files: [...this.files], folders: [...this.folders], retired: { files: [...this.retired.files], folders: [...this.retired.folders] } };
	}

	private get all(): RecordMap[] {
		return [this.files, this.folders, this.retired.files, this.retired.folders];
	}

	clear(): void {
		for (const map of this.all) map.clear();
		this.ids.clear();
	}

	file(path: string): IdentityRecord | undefined {
		return this.files.get(path);
	}

	folder(path: string): IdentityRecord | undefined {
		return this.folders.get(path);
	}

	/** Call as soon as a rename is reported, before the index is reconciled. */
	rename(from: string, to: string): void {
		for (const map of this.all) {
			for (const [path, record] of [...map]) {
				if (!isInside(path, from)) continue;
				map.delete(path);
				map.set(to + path.slice(from.length), record);
			}
		}
	}

	/** Makes the registry match the index exactly. Returns whether anything changed. */
	reconcile(index: VaultIndex): boolean {
		const changed = this.retire(this.files, this.retired.files, index.files) + this.retire(this.folders, this.retired.folders, index.folders);
		const returned = this.restore(this.files, this.retired.files, index.files) + this.restore(this.folders, this.retired.folders, index.folders);
		const newFiles = [...index.files.values()].filter((entry) => !this.files.has(entry.path));
		const newFolders = [...index.folders.keys()].filter((path) => !this.folders.has(path));
		if (changed + returned + newFiles.length + newFolders.length === 0) return false;
		const lostFiles = this.retired.files;
		const lostFolders = this.retired.folders;

		// Recognise files that moved while nobody was watching.
		const byTrait = new Map<string, [string, IdentityRecord][]>();
		for (const item of lostFiles) {
			const trait = `${item[1].ctime}:${item[1].size}`;
			byTrait.set(trait, [...(byTrait.get(trait) ?? []), item]);
		}
		const folderVotes = new Map<string, Map<string, number>>();
		newFiles.sort((a, b) => a.ctime - b.ctime || (a.path < b.path ? -1 : 1));
		for (const entry of newFiles) {
			const matches = byTrait.get(`${entry.ctime}:${entry.size}`);
			const match = matches?.length === 1 ? matches.pop() : undefined;
			if (match) {
				this.files.set(entry.path, match[1]);
				lostFiles.delete(match[0]);
				const oldFolder = match[0].slice(0, Math.max(0, match[0].lastIndexOf('/')));
				const votes = folderVotes.get(entry.parent) ?? new Map<string, number>();
				votes.set(oldFolder, (votes.get(oldFolder) ?? 0) + 1);
				folderVotes.set(entry.parent, votes);
			}
		}

		newFolders.sort();
		let folderOrder = nextOrder(this.folders, this.retired.folders);
		for (const path of newFolders) {
			const best = [...(folderVotes.get(path) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0];
			const record = best === undefined ? undefined : lostFolders.get(best);
			if (record && best !== undefined) {
				lostFolders.delete(best);
				this.folders.set(path, record);
			} else {
				this.folders.set(path, this.create('folder', path, folderOrder++, 0, 0));
			}
		}
		let order = nextOrder(this.files, this.retired.files);
		for (const entry of newFiles) {
			if (this.files.has(entry.path)) continue;
			this.files.set(entry.path, this.create('file', entry.path, order++, entry.ctime, entry.size));
		}
		for (const entry of index.files.values()) {
			const record = this.files.get(entry.path);
			if (record) record.size = entry.size;
		}
		this.forgetOldest();
		return true;
	}

	/** Sets records aside whose path is no longer in the index. Returns how many. */
	private retire(records: RecordMap, retired: RecordMap, present: ReadonlyMap<string, unknown>): number {
		let count = 0;
		for (const [path, record] of records) {
			if (present.has(path)) continue;
			records.delete(path);
			retired.set(path, record);
			count++;
		}
		return count;
	}

	/** Brings records back whose path has reappeared. Returns how many. */
	private restore(records: RecordMap, retired: RecordMap, present: ReadonlyMap<string, unknown>): number {
		let count = 0;
		for (const [path, record] of retired) {
			if (!present.has(path)) continue;
			retired.delete(path);
			if (records.has(path)) {
				this.ids.delete(record.id);
				continue;
			}
			records.set(path, record);
			count++;
		}
		return count;
	}

	private forgetOldest(): void {
		for (const map of [this.retired.files, this.retired.folders]) {
			for (const [path, record] of map) {
				if (map.size <= RETIRED_LIMIT) break;
				map.delete(path);
				this.ids.delete(record.id);
			}
		}
	}

	private create(type: 'file' | 'folder', path: string, order: number, ctime: number, size: number): IdentityRecord {
		// The path a thing was first seen under names it, so two devices agree without sharing data.
		let id = '';
		for (let salt = 0; id === '' || this.ids.has(id); salt++) id = type.slice(0, 2) + hashString(path, salt).toString(36);
		this.ids.add(id);
		return { id, order, ctime, size };
	}
}

function nextOrder(...maps: RecordMap[]): number {
	let highest = -1;
	for (const records of maps) for (const record of records.values()) highest = Math.max(highest, record.order);
	return highest + 1;
}
