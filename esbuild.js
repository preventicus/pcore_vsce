const esbuild = require("esbuild");
const fs = require("node:fs");
const path = require("node:path");

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/**
 * @type {import('esbuild').Plugin}
 */
const esbuildProblemMatcherPlugin = {
	name: 'esbuild-problem-matcher',

	setup(build) {
		build.onStart(() => {
			console.log('[watch] build started');
		});
		build.onEnd((result) => {
			result.errors.forEach(({ text, location }) => {
				console.error(`✘ [ERROR] ${text}`);
				console.error(`    ${location.file}:${location.line}:${location.column}:`);
			});
			console.log('[watch] build finished');
		});
	},
};

/**
 * Copies the parts of the Monaco editor that the webview loads into dist/monaco, because node_modules
 * is not part of the packaged extension. Only JSON is used, so the other language services are left out.
 */
function copyMonaco() {
	const source = path.join(__dirname, 'node_modules', 'monaco-editor', 'min', 'vs');
	const target = path.join(__dirname, 'dist', 'monaco', 'vs');
	fs.rmSync(target, { recursive: true, force: true });
	for (const part of ['loader.js', 'base', 'editor', path.join('language', 'json')]) {
		fs.cpSync(path.join(source, part), path.join(target, part), { recursive: true });
	}
}

async function main() {
	copyMonaco();
	const ctx = await esbuild.context({
		entryPoints: [
			'src/extension.ts'
		],
		bundle: true,
		format: 'cjs',
		minify: production,
		sourcemap: !production,
		sourcesContent: false,
		platform: 'node',
		outfile: 'dist/extension.js',
		external: ['vscode'],
		logLevel: 'silent',
		plugins: [
			/* add to the end of plugins array */
			esbuildProblemMatcherPlugin,
		],
	});
	if (watch) {
		await ctx.watch();
	} else {
		await ctx.rebuild();
		await ctx.dispose();
	}
}

main().catch(e => {
	console.error(e);
	process.exit(1);
});
