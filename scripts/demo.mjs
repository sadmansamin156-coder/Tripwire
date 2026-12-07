// @ts-check
// [Ember, 6 Dec 2026] `npm run demo`: one command from a fresh clone to a page that can
// be scanned. Builds the extension and the proxy, looks for local Granite, starts the
// proxy and the Demo Shop, and says what to open. Without Granite it says which piece is
// missing and the command that fixes it, then carries on with fixed answers, and the
// panel's footer then reads "Granite is not running".
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
if (existsSync('proxy/.env')) process.loadEnvFile('proxy/.env');

const env = process.env;
const ollama = env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const model = env.OLLAMA_MODEL ?? 'granite4:micro';
const proxyPort = env.PORT ?? '3001';

/** Which Granite the proxy would use, as proxy/src/granite.ts chooses it. */
function chosenBackend() {
  const explicit = env.GRANITE_BACKEND;
  if (explicit === 'ollama' || explicit === 'watsonx' || explicit === 'mock') return explicit;
  if (env.WATSONX_MOCK === '1') return 'mock';
  return (env.WATSONX_API_KEY ?? '') !== '' ? 'watsonx' : 'ollama';
}

/** What is missing for local Granite, as one line with its fix; null when it is ready. */
async function ollamaProblem() {
  let tags;
  try {
    const res = await fetch(`${ollama}/api/tags`, { signal: AbortSignal.timeout(3000) });
    tags = await res.json();
  } catch {
    return `Ollama is not running at ${ollama}. Start it with: ollama serve`;
  }
  const names = Array.isArray(tags?.models) ? tags.models.map((m) => String(m?.name)) : [];
  const wanted = model.includes(':') ? model : `${model}:latest`;
  if (!names.includes(wanted))
    return `The model ${model} is not installed. Install it with: ollama pull ${model}`;
  return null;
}

for (const script of ['scripts/build.mjs', 'scripts/build-proxy.mjs']) {
  const built = spawnSync(process.execPath, [script], { stdio: 'inherit' });
  if (built.status !== 0) process.exit(built.status ?? 1);
}

let backend = chosenBackend();
let note = '';
if (backend === 'ollama') {
  const problem = await ollamaProblem();
  if (problem) {
    backend = 'mock';
    note = `${problem}\n  Carrying on with fixed answers; run this again once it is there.`;
  }
}

const children = [
  spawn(process.execPath, ['proxy/dist/server.js'], {
    stdio: 'inherit',
    env: { ...env, GRANITE_BACKEND: backend, PORT: proxyPort },
  }),
  spawn(process.execPath, ['tests/e2e/serve.mjs'], {
    stdio: 'inherit',
    env: { ...env, PORT: '4173' },
  }),
];
const stop = () => {
  for (const child of children) child.kill();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) {
  // One of the two could not start (its port is taken, most likely): stop the other.
  child.on('exit', (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
}

const granite =
  backend === 'ollama'
    ? `${model}, on this computer (${ollama})`
    : backend === 'watsonx'
      ? 'IBM watsonx.ai'
      : 'not running: fixed answers';
// Chrome on Windows reaches a folder inside WSL by its network path.
const here = path.join(root, 'extension', 'dist');
const dist = env.WSL_DISTRO_NAME
  ? `\\\\wsl.localhost\\${env.WSL_DISTRO_NAME}${here.replaceAll('/', '\\')}`
  : here;
setTimeout(() => {
  console.log(`
Tripwire is ready.

  Demo Shop   http://localhost:4173/product.html
  Proxy       http://localhost:${proxyPort}/classify
  Granite     ${granite}
${note ? `\n  ${note}\n` : ''}
  Load the extension once: open chrome://extensions, turn on Developer mode,
  choose "Load unpacked" and select
    ${dist}

  Then open the Demo Shop and click the Tripwire button. Ctrl+C stops everything.
`);
}, 600);
