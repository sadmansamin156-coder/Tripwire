// Tripwire – options page script
// Bob, Phase 0: the stub. Ember, 30 Nov 2026: the settings (brief §8). Settings live
// in chrome.storage.local: proxyUrl (read by proxyClient.ts in the worker) and
// showLowConfidence (read by content.ts at each scan).
import { DEFAULT_PROXY_URL } from './config.js';
import { forgetHistory } from './proof/history.js';
import { SITE_PREFIX, siteOf, type Visit } from './siteHistory.js';
// [Ember, 6 Dec 2026] The checks are read and written through the module the panel uses.
import { CHECKS, CHECK_GROUPS, readChecksOff, setCheck } from './settings.js';
import { PRIVACY, PRIVACY_PARTS } from './privacyText.js';

const form = document.getElementById('proxy-form') as HTMLFormElement;
const input = document.getElementById('proxy') as HTMLInputElement;
const note = document.getElementById('proxy-note') as HTMLParagraphElement;
const DEFAULT_NOTE = note.textContent;

function say(text: string, error = false): void {
  note.textContent = text;
  note.classList.toggle('error', error);
}

/** Returns a usable proxy URL, or null with the reason shown. */
function parseProxy(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    say('That is not a web address. It should look like http://localhost:3001/classify.', true);
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    say('Use https, or http only for this computer (localhost).', true);
    return null;
  }
  return url;
}

async function load(): Promise<void> {
  const stored = await chrome.storage.local.get(['proxyUrl']);
  input.value = typeof stored.proxyUrl === 'string' ? stored.proxyUrl : DEFAULT_PROXY_URL;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = parseProxy(input.value);
  if (!url) return;
  const origin = `${url.origin}/*`;
  // A new host needs the shopper's permission (optional_host_permissions); the
  // request must come straight from this click.
  void chrome.permissions
    .request({ origins: [origin] })
    .then(async (granted) => {
      if (!granted) {
        say(`Tripwire needs permission to reach ${url.host}. Nothing was changed.`, true);
        return;
      }
      if (url.href === DEFAULT_PROXY_URL) await chrome.storage.local.remove('proxyUrl');
      else await chrome.storage.local.set({ proxyUrl: url.href });
      input.value = url.href;
      say('Saved. The next scan uses this address.');
    })
    .catch(() => {
      say('Could not save the address. Please try again.', true);
    });
});

input.addEventListener('input', () => {
  if (note.classList.contains('error')) say(DEFAULT_NOTE);
});

// [Ember, 30 Nov 2026] Checks the shopper can switch off. Stored as the list that is
// off, so a check added later starts on for everyone.
// [Ember, 6 Dec 2026] The switches are drawn from the list the panel's Settings tab
// uses: the same groups, labels and order in both places.
const checksBox = document.getElementById('checks') as HTMLDivElement;
for (const name of CHECK_GROUPS) {
  const id = `grp-${name.toLowerCase()}-h`;
  const title = document.createElement('h2');
  title.id = id;
  title.textContent = name;
  const group = document.createElement('section');
  group.className = 'group';
  group.setAttribute('aria-labelledby', id);
  for (const c of CHECKS.filter((check) => check.group === name)) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    const label = document.createElement('label');
    label.id = `chk-${c.id}-label`;
    label.htmlFor = `chk-${c.id}`;
    label.textContent = c.label;
    const sw = document.createElement('button');
    sw.type = 'button';
    sw.className = 'switch check';
    sw.id = `chk-${c.id}`;
    sw.dataset.check = c.id;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', 'true');
    sw.setAttribute('aria-labelledby', label.id);
    sw.appendChild(Object.assign(document.createElement('span'), { className: 'knob' }));
    cell.append(label, sw);
    group.appendChild(cell);
  }
  checksBox.append(title, group);
}
const checks = Array.from(document.querySelectorAll<HTMLButtonElement>('.switch.check'));

async function loadChecks(): Promise<void> {
  const off = await readChecksOff();
  for (const sw of checks)
    sw.setAttribute('aria-checked', String(!off.has(sw.dataset.check ?? '')));
}

for (const sw of checks) {
  sw.addEventListener('click', () => {
    const on = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(on));
    void setCheck(sw.dataset.check ?? '', on);
  });
}

void load();
void loadChecks();
// The panel's Settings tab changes the same checks while this page is open.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && ('checksOff' in changes || 'remember' in changes)) void loadChecks();
});

// [Ember] The whole cell is the field's target, not only its 32px box (motion rule 8).
form.addEventListener('pointerdown', (e) => {
  if (e.target !== form) return;
  e.preventDefault();
  input.focus();
});

// [Ember, 6 Dec 2026] Privacy: the same four parts the panel shows under "Your data".
const when = document.getElementById('privacy-when') as HTMLDivElement;
for (const part of PRIVACY_PARTS) {
  const cell = document.createElement('div');
  cell.className = 'cell block';
  const title = document.createElement('h3');
  title.textContent = part.title;
  const text = document.createElement('p');
  text.textContent = PRIVACY[part.key];
  cell.append(title, text);
  when.before(cell);
}

// [Ember, 1 Dec 2026] Forget what Tripwire remembers about pages (proof over days).
const forget = document.getElementById('forget') as HTMLButtonElement;
const forgetNote = document.getElementById('forget-note') as HTMLSpanElement;
forget.addEventListener('click', () => {
  void forgetHistory()
    .then((n) => {
      forgetNote.textContent =
        n === 0
          ? 'Nothing was remembered.'
          : `Forgotten: ${String(n)} ${n === 1 ? 'record' : 'records'}.`;
    })
    .catch(() => {
      forgetNote.textContent = 'Could not clear it. Please try again.';
    });
});

// [Ember, 1 Dec 2026] Automatic scanning. The permission request must come straight
// from this click; the worker registers the script when autoScan changes.
const AUTO_ORIGINS = ['https://*/*', 'http://*/*'];
const autoSwitch = document.getElementById('auto') as HTMLButtonElement;
const autoNote = document.getElementById('auto-note') as HTMLParagraphElement;
const AUTO_NOTE = autoNote.textContent;

async function loadAuto(): Promise<void> {
  const stored = await chrome.storage.local.get('autoScan');
  const granted = await chrome.permissions.contains({ origins: AUTO_ORIGINS });
  autoSwitch.setAttribute('aria-checked', String(stored.autoScan === true && granted));
}

autoSwitch.addEventListener('click', () => {
  const on = autoSwitch.getAttribute('aria-checked') !== 'true';
  autoNote.textContent = AUTO_NOTE;
  autoNote.classList.remove('error');
  if (!on) {
    autoSwitch.setAttribute('aria-checked', 'false');
    void chrome.storage.local.set({ autoScan: false });
    return;
  }
  void chrome.permissions
    .request({ origins: AUTO_ORIGINS })
    .then(async (granted) => {
      if (!granted) {
        autoNote.textContent =
          'Tripwire needs permission to read pages to check them as they open. Nothing was changed.';
        autoNote.classList.add('error');
        return;
      }
      autoSwitch.setAttribute('aria-checked', 'true');
      await chrome.storage.local.set({ autoScan: true });
    })
    .catch(() => {
      autoNote.textContent = 'Could not turn it on. Please try again.';
      autoNote.classList.add('error');
    });
});

void loadAuto();

// [Ember, 1 Dec 2026] Segmented controls: sensitivity, and when an automatic check opens
// the full panel. Arrow keys move the choice, as in a native radio group.
const DEFAULTS: Record<string, string> = {
  sensitivity: 'balanced',
  autoOpen: 'found',
  stayMinutes: '5',
};

function choose(seg: HTMLElement, value: string): void {
  const options = Array.from(seg.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const i = Math.max(
    0,
    options.findIndex((b) => b.dataset.value === value),
  );
  options.forEach((b, k) => {
    b.setAttribute('aria-checked', String(k === i));
    b.tabIndex = k === i ? 0 : -1;
  });
  seg.style.setProperty('--i', String(i));
}

async function loadSegs(): Promise<void> {
  const stored = await chrome.storage.local.get([
    'sensitivity',
    'showLowConfidence',
    'autoOpen',
    'stayMinutes',
  ]);
  for (const seg of document.querySelectorAll<HTMLElement>('.seg')) {
    const key = seg.dataset.key ?? '';
    let value = typeof stored[key] === 'string' ? stored[key] : (DEFAULTS[key] ?? '');
    // The old "show low-confidence findings" switch reads as Everything.
    if (
      key === 'sensitivity' &&
      stored.sensitivity === undefined &&
      stored.showLowConfidence === true
    )
      value = 'all';
    choose(seg, value);
  }
}

for (const seg of document.querySelectorAll<HTMLElement>('.seg')) {
  const key = seg.dataset.key ?? '';
  const options = Array.from(seg.querySelectorAll<HTMLButtonElement>('[role="radio"]'));
  const pick = (b: HTMLButtonElement): void => {
    const value = b.dataset.value ?? '';
    choose(seg, value);
    const patch: Record<string, unknown> = { [key]: value };
    if (key === 'sensitivity') patch.showLowConfidence = value === 'all';
    void chrome.storage.local.set(patch);
  };
  options.forEach((b) => {
    b.addEventListener('click', () => pick(b));
  });
  seg.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const at = options.findIndex((b) => b.getAttribute('aria-checked') === 'true');
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1;
    const next = options[(at + step + options.length) % options.length];
    if (!next) return;
    pick(next);
    next.focus();
  });
}

void loadSegs();

// [Ember, 1 Dec 2026] Sites automatic checks leave alone.
const pausedList = document.getElementById('paused') as HTMLUListElement;
const pauseForm = document.getElementById('pause-form') as HTMLFormElement;
const pauseInput = document.getElementById('pause-host') as HTMLInputElement;
const pauseNote = document.getElementById('pause-note') as HTMLParagraphElement;
const PAUSE_NOTE = pauseNote.textContent;

async function readPaused(): Promise<string[]> {
  const stored = await chrome.storage.local.get('autoPaused');
  return Array.isArray(stored.autoPaused) ? stored.autoPaused.map(String) : [];
}

function drawPaused(list: string[]): void {
  pausedList.replaceChildren();
  for (const host of list) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'host';
    name.textContent = host;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'link';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Check ${host} automatically again`);
    remove.addEventListener('click', () => {
      void readPaused().then(async (now) => {
        const next = now.filter((h) => h !== host);
        await chrome.storage.local.set({ autoPaused: next });
        drawPaused(next);
        pauseNote.textContent = `${host} is checked automatically again.`;
      });
    });
    li.append(name, remove);
    pausedList.appendChild(li);
  }
}

pauseForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const host = siteOf(pauseInput.value);
  pauseNote.classList.toggle('error', host === null);
  if (!host) {
    pauseNote.textContent = 'That is not a site. It should look like example.com.';
    return;
  }
  void readPaused().then(async (now) => {
    const next = now.includes(host) ? now : [...now, host];
    await chrome.storage.local.set({ autoPaused: next });
    drawPaused(next);
    pauseInput.value = '';
    pauseNote.textContent = `Automatic checks will leave ${host} alone.`;
  });
});

pauseInput.addEventListener('input', () => {
  if (pauseNote.classList.contains('error')) {
    pauseNote.classList.remove('error');
    pauseNote.textContent = PAUSE_NOTE;
  }
});

// The panel's pause symbol adds sites while this page is open: keep the list current.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'autoPaused' in changes) void readPaused().then(drawPaused);
});

void readPaused().then(drawPaused);

// [Ember, 1 Dec 2026] Site age: off until the shopper turns it on. Only the site's
// name goes to the public registry, through the shopper's own Tripwire proxy.
const ageSwitch = document.getElementById('domain-age') as HTMLButtonElement;
void chrome.storage.local.get('domainAge').then((stored) => {
  ageSwitch.setAttribute('aria-checked', String(stored.domainAge === true));
});
ageSwitch.addEventListener('click', () => {
  const on = ageSwitch.getAttribute('aria-checked') !== 'true';
  ageSwitch.setAttribute('aria-checked', String(on));
  void chrome.storage.local.set({ domainAge: on });
});

// [Ember, 1 Dec 2026] Sites checked: each site's latest score, searchable, exportable.
interface SiteRow {
  site: string;
  score: number;
  when: number;
  visits: Visit[];
}

const histList = document.getElementById('hist-list') as HTMLUListElement;
const histSearch = document.getElementById('hist-search') as HTMLInputElement;
const histExport = document.getElementById('hist-export') as HTMLButtonElement;
const histNote = document.getElementById('hist-note') as HTMLParagraphElement;
let histRows: SiteRow[] = [];

function bandOf(score: number): string {
  if (score >= 80) return 'straightforward';
  if (score >= 50) return 'some_pressure';
  return 'manipulative';
}

const BAND_WORDS: Record<string, string> = {
  straightforward: 'Mostly clear',
  some_pressure: 'Some concerns',
  manipulative: 'Serious concerns',
};

async function readSites(): Promise<SiteRow[]> {
  const all = await chrome.storage.local.get(null);
  const rows: SiteRow[] = [];
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(SITE_PREFIX) || !Array.isArray(value)) continue;
    const visits = (value as Visit[]).filter(
      (v) => typeof v.s === 'number' && typeof v.t === 'number',
    );
    const last = visits[visits.length - 1];
    if (!last) continue;
    rows.push({ site: key.slice(SITE_PREFIX.length), score: last.s, when: last.t, visits });
  }
  return rows.sort((a, b) => b.when - a.when);
}

function drawSites(): void {
  const q = histSearch.value.trim().toLowerCase();
  const shown = histRows.filter((r) => r.site.includes(q));
  histList.replaceChildren();
  histExport.disabled = histRows.length === 0;
  if (shown.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent =
      histRows.length === 0
        ? 'No sites checked yet.'
        : `No site matches “${histSearch.value.trim()}”.`;
    histList.appendChild(li);
    return;
  }
  for (const r of shown) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'host';
    name.textContent = r.site;
    const when = document.createElement('span');
    when.className = 'when';
    when.textContent = new Date(r.when).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
    const score = document.createElement('span');
    score.className = 'score';
    score.dataset.band = bandOf(r.score);
    score.textContent = String(r.score);
    li.setAttribute(
      'aria-label',
      `${r.site}: trust score ${String(r.score)}, ${BAND_WORDS[bandOf(r.score)] ?? ''}, last checked ${when.textContent}`,
    );
    li.append(name, when, score);
    histList.appendChild(li);
  }
}

async function loadSites(): Promise<void> {
  histRows = await readSites();
  drawSites();
}

histSearch.addEventListener('input', drawSites);
histExport.addEventListener('click', () => {
  const data = {
    exported: new Date().toISOString(),
    note: 'Trust scores Tripwire measured on this computer. Higher is better (0–100).',
    sites: histRows.map((r) => ({
      site: r.site,
      latestScore: r.score,
      band: BAND_WORDS[bandOf(r.score)],
      checks: r.visits.map((v) => ({ score: v.s, when: new Date(v.t).toISOString(), page: v.p })),
    })),
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tripwire-sites-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
  histNote.textContent = `Saved ${String(histRows.length)} ${histRows.length === 1 ? 'site' : 'sites'} as a file.`;
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some((k) => k.startsWith(SITE_PREFIX)))
    void loadSites();
});

void loadSites();

// [Ember, 1 Dec 2026] The version the notes describe.
const versionLabel = document.getElementById('new-version');
if (versionLabel) versionLabel.textContent = `Version ${chrome.runtime.getManifest().version}`;
