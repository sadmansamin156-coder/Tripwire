// Tripwire – settings.ts
// [Ember, 6 Dec 2026] The settings both places change: the panel's Settings tab and the
// settings page. One module holds the storage keys and their reads and writes, so the
// two cannot disagree. Everything lives in chrome.storage.local, on this device.
import { SITE_PREFIX } from './siteHistory.js';

/** The groups, in the order both settings places show them. Memory is last: the panel
 *  puts its Forget button there. */
export const CHECK_GROUPS = ['Tricks', 'Prices', 'Site', 'Tracking', 'Memory'] as const;
export type CheckGroup = (typeof CHECK_GROUPS)[number];

/** Every check the buyer can switch off, with the label its switch carries. Stored as
 *  the list that is off (`checksOff`), so a check added later starts on for everyone.
 *  [Ember, 8 Dec 2026] Sir's order: after a scan, nothing is kept. So remembering is the
 *  one switch that starts off; it is on only when the buyer turned it on (`remember`). */
export const CHECKS: { id: string; label: string; group: CheckGroup }[] = [
  { id: 'fake_urgency', label: 'Countdowns', group: 'Tricks' },
  { id: 'false_scarcity', label: 'Pressure tactics', group: 'Tricks' },
  { id: 'obstruction', label: 'Hard to cancel', group: 'Tricks' },
  { id: 'confirmshaming', label: 'Guilt-trip wording', group: 'Tricks' },
  { id: 'sneaking', label: 'Pre-ticked boxes', group: 'Tricks' },
  { id: 'trick_wording', label: 'Confusing wording', group: 'Tricks' },
  { id: 'disguised_ads', label: 'Hidden ads', group: 'Tricks' },
  { id: 'hidden_costs', label: 'Hidden fees', group: 'Prices' },
  { id: 'price_bait', label: 'Price catches', group: 'Prices' },
  { id: 'forced_continuity', label: 'Hidden subscriptions', group: 'Prices' },
  { id: 'deals', label: 'Deal maths', group: 'Prices' },
  { id: 'site', label: 'Site check', group: 'Site' },
  { id: 'payment', label: 'Payment check', group: 'Site' },
  { id: 'delivery', label: 'Delivery and returns', group: 'Site' },
  { id: 'reviews', label: 'Review check', group: 'Site' },
  { id: 'stream', label: 'Streaming check', group: 'Site' },
  { id: 'trackers', label: 'Trackers', group: 'Tracking' },
  { id: 'history', label: 'Remember across visits', group: 'Memory' },
];

/** The checks that are off, from what is stored. */
export function checksOffFrom(stored: Record<string, unknown>): Set<string> {
  const off = new Set(Array.isArray(stored.checksOff) ? stored.checksOff.map(String) : []);
  off.delete('history');
  if (stored.remember !== true) off.add('history');
  return off;
}

export async function readChecksOff(): Promise<Set<string>> {
  return checksOffFrom(await chrome.storage.local.get(['checksOff', 'remember']));
}

export async function setCheck(id: string, on: boolean): Promise<void> {
  if (id === 'history') {
    await chrome.storage.local.set({ remember: on });
    return;
  }
  const off = await readChecksOff();
  off.delete('history');
  if (on) off.delete(id);
  else off.add(id);
  await chrome.storage.local.set({ checksOff: [...off] });
}

export async function readFindingPrefs(): Promise<{
  sensitivity: string;
  showLowConfidence: boolean;
}> {
  const stored = await chrome.storage.local.get(['sensitivity', 'showLowConfidence']);
  const low = stored.showLowConfidence === true;
  const sensitivity =
    typeof stored.sensitivity === 'string' ? stored.sensitivity : low ? 'all' : 'balanced';
  return { sensitivity, showLowConfidence: sensitivity === 'all' };
}

/** "Show low-confidence findings": on is the settings page's "Everything"; off goes
 *  back to "Balanced", and leaves a stricter choice as it was. */
export async function setShowLow(on: boolean): Promise<void> {
  const { sensitivity } = await readFindingPrefs();
  if (on) await chrome.storage.local.set({ sensitivity: 'all', showLowConfidence: true });
  else if (sensitivity === 'all')
    await chrome.storage.local.set({ sensitivity: 'balanced', showLowConfidence: false });
}

/** How many sites Tripwire remembers (keys under SITE_PREFIX). */
export async function rememberedSites(): Promise<number> {
  const all = await chrome.storage.local.get(null);
  return Object.keys(all).filter((k) => k.startsWith(SITE_PREFIX)).length;
}
