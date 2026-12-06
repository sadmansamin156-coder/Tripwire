// @ts-check
// [Ember, 30 Nov 2026] Bundles the proxy into one file with its only dependency (zod),
// so it runs with plain `node` locally and in a dependency-free container.
import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['proxy/src/server.ts'],
  outfile: 'proxy/dist/server.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  logLevel: 'warning',
});
console.log('Proxy built: proxy/dist/server.js');
