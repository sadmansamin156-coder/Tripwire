// Tripwire – ui/settingsView.ts
// [Ember, 6 Dec 2026] The Settings tab under More: what a buyer changes while shopping.
// The rest (the proxy address, automatic scans, the sites checked) stays on the full
// settings page, one press further. Its styles are in panel.ts, with the panel's own.
import {
  CHECKS,
  readChecksOff,
  readFindingPrefs,
  rememberedSites,
  setCheck,
  setShowLow,
  type CheckGroup,
} from '../settings.js';
import { forgetHistory } from '../proof/history.js';
import type { ExtensionMessage } from '../types.js';

/** What happens to the buyer's data, in three short paragraphs. */
export const YOUR_DATA = [
  'What is sent: short snippets of the page Tripwire suspects, and the summary lines, go to IBM Granite through the proxy on this computer. When you click the Tripwire button, the site’s name alone (such as example.shop) goes to the public domain registry and the Internet Archive.',
  'What is kept: countdowns and stock claims per page, prices per shop, each site’s score per visit and its public records for a week. That is in effect a record of sites you checked. It stays in this browser, and Forget clears it.',
  'Nothing reaches Tripwire’s makers: there is no account, no analytics and no server of ours.',
];

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

function heading(text: string): HTMLElement {
  return el('h3', 'sect', text);
}

/** A 44 px row: a label and its switch. */
function switchRow(
  key: string,
  label: string,
  on: boolean,
  change: (on: boolean) => void,
): HTMLElement {
  const row = el('div', 'set-row');
  const name = el('span', 'set-label', label);
  name.id = `tw-set-${key}`;
  const sw = el('button', 'switch');
  sw.type = 'button';
  sw.setAttribute('role', 'switch');
  sw.setAttribute('aria-checked', String(on));
  sw.setAttribute('aria-labelledby', name.id);
  sw.dataset.check = key;
  sw.appendChild(el('span', 'knob'));
  sw.addEventListener('click', () => {
    const next = sw.getAttribute('aria-checked') !== 'true';
    sw.setAttribute('aria-checked', String(next));
    change(next);
  });
  row.append(name, sw);
  return row;
}

/** Builds the Settings tab in `root`. `onChange` is called when a check changes: the
 *  page in front of the buyer was scanned with the old choice. */
export async function renderSettings(root: HTMLElement, onChange: () => void): Promise<void> {
  const [off, prefs, sites] = await Promise.all([
    readChecksOff(),
    readFindingPrefs(),
    rememberedSites(),
  ]);
  const check = (id: string, label: string): HTMLElement =>
    switchRow(id, label, !off.has(id), (on) => {
      void setCheck(id, on).then(onChange);
    });
  const group = (...rows: HTMLElement[]): HTMLElement => {
    const box = el('div', 'group set');
    box.append(...rows);
    return box;
  };
  root.replaceChildren();

  for (const name of ['Tricks', 'Prices', 'Site', 'Tracking'] satisfies CheckGroup[]) {
    root.append(
      heading(name),
      group(...CHECKS.filter((c) => c.group === name).map((c) => check(c.id, c.label))),
    );
  }

  // Memory: what Tripwire keeps between visits, and the way to clear it.
  const forget = el('button', 'tinted set-forget');
  forget.type = 'button';
  const count = (n: number): void => {
    forget.disabled = n === 0;
    forget.textContent =
      n === 0 ? 'Nothing remembered' : `Forget ${String(n)} ${n === 1 ? 'site' : 'sites'}`;
  };
  count(sites);
  forget.addEventListener('click', () => {
    void forgetHistory().then(() => {
      forget.disabled = true;
      forget.innerHTML =
        '<svg class="glyph ok-mark" viewBox="0 0 16 16" aria-hidden="true"><path pathLength="1" d="M4 8.4l2.6 2.6L12 5.4"/></svg><span>Forgotten</span>';
    });
  });
  const forgetRow = el('div', 'set-row');
  forgetRow.appendChild(forget);
  root.append(heading('Memory'), group(check('history', 'Remember across visits'), forgetRow));

  root.append(
    heading('Findings'),
    group(
      switchRow('low', 'Show low-confidence findings', prefs.showLowConfidence, (on) => {
        void setShowLow(on).then(onChange);
      }),
    ),
  );

  const data = el('div', 'card set-data');
  data.append(...YOUR_DATA.map((text) => el('p', '', text)));
  root.append(heading('Your data'), data);

  const all = el('button', 'set-row set-all', 'All settings');
  all.type = 'button';
  all.insertAdjacentHTML(
    'beforeend',
    '<svg width="6" height="10" viewBox="0 0 6 10" fill="none" aria-hidden="true"><path d="M1 1l4 4-4 4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  );
  all.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' } satisfies ExtensionMessage);
  });
  root.append(group(all));
}
