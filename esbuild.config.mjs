import esbuild from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { builtinModules } from 'node:module';

// production: minified main.js + styles.css at the repository root.
// (none):     same outputs, unminified, rebuilt on change.
// preview:    the engine in a plain browser page with an invented vault.
const mode = process.argv[2] ?? 'dev';

const copyStyles = (target) => ({
	name: 'copy-styles',
	setup(build) {
		build.onEnd(() => copyFile('styles/styles.css', target));
	},
});

const shared = { loader: { '.webp': 'base64' }, bundle: true, target: 'es2022', logLevel: 'info', treeShaking: true };

const plugin = {
	...shared,
	entryPoints: ['src/main.ts'],
	outfile: 'main.js',
	format: 'cjs',
	external: ['obsidian', 'electron', ...builtinModules],
	minify: mode === 'production',
	sourcemap: mode === 'production' ? false : 'inline',
	plugins: [copyStyles('styles.css')],
};

if (mode === 'production') {
	await esbuild.build(plugin);
} else if (mode === 'preview') {
	await mkdir('.preview', { recursive: true });
	await copyFile('tests/preview/index.html', '.preview/index.html');
	const ctx = await esbuild.context({
		...shared,
		entryPoints: ['tests/preview/preview.ts'],
		outfile: '.preview/preview.js',
		format: 'iife',
		sourcemap: 'inline',
		alias: { obsidian: './tests/preview/obsidian-stub.ts' },
		plugins: [copyStyles('.preview/styles.css')],
	});
	await ctx.watch();
	const { port } = await ctx.serve({ servedir: '.preview', host: '127.0.0.1', port: 5199 });
	console.log(`Preview: http://127.0.0.1:${port}`);
} else {
	const ctx = await esbuild.context(plugin);
	await ctx.watch();
}
