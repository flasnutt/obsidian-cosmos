// Shared by npm scripts and all three GitHub workflows, so the rules live in one place.
import { readFile, stat, writeFile } from 'node:fs/promises';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const problems = [];
const expect = (ok, message) => ok || problems.push(message);

const [task, argument] = process.argv.slice(2);
const manifest = await readJson('manifest.json');
const pkg = await readJson('package.json');

switch (task) {
	case 'manifest': {
		const versions = await readJson('versions.json');
		for (const key of ['id', 'name', 'version', 'minAppVersion', 'description', 'author'])
			expect(typeof manifest[key] === 'string' && manifest[key], `manifest.json: "${key}" is missing`);
		expect(typeof manifest.isDesktopOnly === 'boolean', 'manifest.json: "isDesktopOnly" must be true or false');
		expect(/^\d+\.\d+\.\d+$/.test(manifest.version), 'manifest.json: "version" must look like 1.2.3');
		expect(manifest.description.length <= 250, 'manifest.json: "description" is longer than 250 characters');
		expect(manifest.version === pkg.version, `Versions differ: manifest ${manifest.version}, package ${pkg.version}`);
		expect(versions[manifest.version] === manifest.minAppVersion, 'versions.json does not list this version');
		// Another copy of the plugin under an older id may still be loaded and hold the old view type.
		const view = await readFile('src/ui/CosmosView.ts', 'utf8');
		const styles = await readFile('styles/styles.css', 'utf8');
		expect(view.includes(`VIEW_TYPE = '${manifest.id}'`), 'The view type in CosmosView.ts must equal the plugin id');
		expect(styles.includes(`[data-type='${manifest.id}']`), 'The view selector in styles.css must use the plugin id');
		break;
	}
	case 'build':
		for (const file of ['main.js', 'manifest.json', 'styles.css']) {
			const info = await stat(file).catch(() => null);
			expect(info && info.size > 0, `${file} is missing or empty`);
		}
		break;
	case 'tag': {
		// Obsidian looks for a release whose tag is exactly the version, without a leading "v".
		const version = argument ?? '';
		expect(version === manifest.version, `Tag ${argument} does not match manifest version ${manifest.version}`);
		expect(version === pkg.version, `Tag ${argument} does not match package version ${pkg.version}`);
		break;
	}
	case 'sync-version': {
		const versions = await readJson('versions.json');
		manifest.version = pkg.version;
		versions[pkg.version] = manifest.minAppVersion;
		await writeFile('manifest.json', JSON.stringify(manifest, null, '\t') + '\n');
		await writeFile('versions.json', JSON.stringify(versions, null, '\t') + '\n');
		break;
	}
	default:
		problems.push(`Unknown task "${task}"`);
}

if (problems.length) {
	console.error(problems.map((p) => `- ${p}`).join('\n'));
	process.exit(1);
}
console.log(`${task}: ok`);
