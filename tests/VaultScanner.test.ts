import { describe, expect, it } from 'vitest';
import { ObjectRegistry } from '../src/core/ObjectRegistry';
import { scanVault, type RawEntry } from '../src/core/VaultScanner';
import { RULES, file, folder, indexOf } from './helpers';

const ENTRIES = [folder('A'), folder('A/B'), folder('Empty'), file('root.md'), file('A/one.md'), file('A/B/two.md'), file('A/board.canvas'), file('A/photo.png')];
const paths = (map: ReadonlyMap<string, unknown>): string[] => [...map.keys()].sort();

describe('VaultIndex', () => {
	it('keeps Markdown files and every folder, including empty ones', () => {
		const index = indexOf(ENTRIES);
		expect(paths(index.files)).toEqual(['A/B/two.md', 'A/one.md', 'root.md']);
		expect(paths(index.folders)).toEqual(['/', 'A', 'A/B', 'Empty']);
	});

	it('includes canvases and attachments only when asked to', () => {
		expect(paths(indexOf(ENTRIES, { markdownOnly: false }).files)).toContain('A/board.canvas');
		expect(paths(indexOf(ENTRIES, { markdownOnly: false }).files)).not.toContain('A/photo.png');
		expect(paths(indexOf(ENTRIES, { markdownOnly: false, includeAttachments: true }).files)).toContain('A/photo.png');
	});

	it('applies excluded, included and hidden folders', () => {
		const entries = [...ENTRIES, folder('AB'), file('AB/x.md'), file('.drafts/y.md')];
		expect(paths(indexOf(entries, { excludedFolders: ['A'] }).folders)).toEqual(['/', 'AB', 'Empty']);
		expect(paths(indexOf(entries, { includedFolders: ['A/B'] }).files)).toEqual(['A/B/two.md']);
		expect(paths(indexOf(entries, { includedFolders: ['A/B'] }).folders)).toEqual(['/', 'A', 'A/B']);
		expect(indexOf(entries).files.has('.drafts/y.md')).toBe(false);
		expect(indexOf(entries, { includeHidden: true }).files.has('.drafts/y.md')).toBe(true);
	});

	it('moves a folder with its contents and removes subtrees', () => {
		const index = indexOf(ENTRIES);
		index.rename('A', 'Empty/A2');
		expect(paths(index.files)).toEqual(['Empty/A2/B/two.md', 'Empty/A2/one.md', 'root.md']);
		index.remove('Empty');
		expect(paths(index.files)).toEqual(['root.md']);
		expect(paths(index.folders)).toEqual(['/']);
	});
});

describe('scanVault', () => {
	it('pauses during large scans and reads hidden folders only when allowed', async () => {
		let pauses = 0;
		let hiddenRead = false;
		const source = {
			*entries(): Iterable<RawEntry> {
				for (let i = 0; i < 9000; i++) yield file(`F${i % 30}/n${i}.md`);
			},
			async *hiddenEntries(): AsyncIterable<RawEntry> {
				hiddenRead = true;
				yield await Promise.resolve(file('.h/z.md'));
			},
		};
		const pause = (): Promise<void> => (pauses++, Promise.resolve());
		const index = await scanVault(source, 'Vault', RULES, pause);
		expect(index.files.size).toBe(9000);
		expect(pauses).toBeGreaterThanOrEqual(4);
		expect(hiddenRead).toBe(false);
		expect((await scanVault(source, 'Vault', { ...RULES, includeHidden: true }, pause)).files.has('.h/z.md')).toBe(true);
	});
});

describe('ObjectRegistry', () => {
	it('keeps identities through renames and folder moves', () => {
		const index = indexOf(ENTRIES);
		const registry = new ObjectRegistry();
		registry.reconcile(index);
		const note = registry.file('A/B/two.md')?.id;
		const inner = registry.folder('A/B')?.id;
		registry.rename('A', 'Moved');
		index.rename('A', 'Moved');
		expect(registry.reconcile(index)).toBe(false);
		expect(registry.file('Moved/B/two.md')?.id).toBe(note);
		expect(registry.folder('Moved/B')?.id).toBe(inner);
	});

	it('does not confuse a new file with a renamed one that used the same path', () => {
		const index = indexOf([file('a.md')]);
		const registry = new ObjectRegistry();
		registry.reconcile(index);
		const first = registry.file('a.md')?.id;
		registry.rename('a.md', 'b.md');
		index.rename('a.md', 'b.md');
		index.add(file('a.md', 5, 99));
		registry.reconcile(index);
		expect(registry.file('b.md')?.id).toBe(first);
		expect(registry.file('a.md')?.id).not.toBe(first);
	});

	it('recognises files and folders moved while Obsidian was closed', () => {
		const registry = new ObjectRegistry();
		registry.reconcile(indexOf([file('Old/a.md', 10, 1), file('Old/b.md', 20, 2)]));
		const ids = [registry.file('Old/a.md')?.id, registry.folder('Old')?.id];
		const restored = new ObjectRegistry();
		restored.load(JSON.parse(JSON.stringify(registry.serialize())));
		restored.reconcile(indexOf([file('New/a.md', 10, 1), file('New/b.md', 20, 2)]));
		expect([restored.file('New/a.md')?.id, restored.folder('New')?.id]).toEqual(ids);
	});

	it('gives excluded files and folders their identity back when they return', () => {
		const registry = new ObjectRegistry();
		registry.reconcile(indexOf(ENTRIES));
		const before = JSON.stringify([registry.file('A/one.md'), registry.folder('A'), registry.folder('A/B')]);
		registry.reconcile(indexOf(ENTRIES, { includedFolders: ['Nowhere'] }));
		expect(registry.folder('A')).toBeUndefined();
		const restored = new ObjectRegistry();
		restored.load(JSON.parse(JSON.stringify(registry.serialize())));
		restored.reconcile(indexOf(ENTRIES));
		expect(JSON.stringify([restored.file('A/one.md'), restored.folder('A'), restored.folder('A/B')])).toBe(before);
	});

	it('ignores damaged stored data', () => {
		const registry = new ObjectRegistry();
		for (const bad of [null, 5, {}, { version: 1, files: 3 }]) registry.load(bad);
		expect(registry.serialize().files).toEqual([]);
	});
});
