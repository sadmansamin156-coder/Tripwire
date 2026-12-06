// @ts-check
import * as esbuild from 'esbuild';
import { argv } from 'node:process';
import { copyFileSync, mkdirSync } from 'node:fs';

const watch = argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const baseESM = {
  bundle: true,
  format: /** @type {const} */ ('esm'),
  platform: 'browser',
  target: 'chrome120',
  sourcemap: 'inline',
  minify: false,
  outdir: 'extension/dist',
  loader: { '.css': 'text' }, // [Ember] panel tokens are inlined into the shadow root
  define: {
    'process.env.NODE_ENV': '"development"',
  },
};

/** @type {import('esbuild').BuildOptions} */
const baseIIFE = {
  ...baseESM,
  format: /** @type {const} */ ('iife'),
};

mkdirSync('extension/dist', { recursive: true });

// Copy static assets (manifest + icons)
copyFileSync('extension/manifest.json', 'extension/dist/manifest.json');
for (const size of [16, 32, 48, 128]) {
  try {
    copyFileSync(`extension/icons/icon${size}.png`, `extension/dist/icon${size}.png`);
  } catch { /* icons may be placeholders */ }
}
// Copy options.html
try {
  copyFileSync('extension/options.html', 'extension/dist/options.html');
  copyFileSync('extension/options.css', 'extension/dist/options.css');
} catch { /* ok */ }

if (watch) {
  const bgCtx = await esbuild.context({ ...baseESM, entryPoints: ['extension/src/background.ts', 'extension/src/options.ts'] });
  const ctCtx = await esbuild.context({ ...baseIIFE, entryPoints: ['extension/src/content.ts', 'extension/src/auto.ts'] });
  await bgCtx.watch();
  await ctCtx.watch();
  console.log('Watching for changes…');
} else {
  const bgResult = await esbuild.build({
    ...baseESM,
    entryPoints: ['extension/src/background.ts', 'extension/src/options.ts'],
    logLevel: 'info',
  });
  const ctResult = await esbuild.build({
    ...baseIIFE,
    entryPoints: ['extension/src/content.ts', 'extension/src/auto.ts'],
    logLevel: 'info',
  });
  if (bgResult.errors.length > 0 || ctResult.errors.length > 0) process.exit(1);
  console.log('Build complete.');
}
