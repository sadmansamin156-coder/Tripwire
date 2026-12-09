// Tripwire – background service worker (Manifest V3)
// This is the ONLY part that talks to the proxy.

import type { ExtensionMessage } from './types.js';
import { callBuyers, callDomainAge, callProxy, callReport, callVerdict } from './proxyClient.js';

// [Ember] The timer and drip-pricing proofs keep their readings in storage.session,
// which content scripts may only use once the worker opens it to them.
void chrome.storage.session
  .setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' })
  .catch(() => undefined);

// [Ember, 1 Dec 2026] Automatic scanning. When the shopper turns it on in Settings (and
// grants web pages), the content script is registered to run as every page opens: it
// checks quietly as a pill and opens the full panel only when it finds something. Turning it off, or taking the
// permission back, unregisters it. Calls are queued so two changes never race.
const AUTO_ID = 'tripwire-auto';
const AUTO_MATCHES = ['https://*/*', 'http://*/*'];
let autoQueue: Promise<void> = Promise.resolve();

async function applyAuto(): Promise<void> {
  const stored = await chrome.storage.local.get('autoScan');
  const granted = await chrome.permissions.contains({ origins: AUTO_MATCHES });
  const want = stored.autoScan === true && granted;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [AUTO_ID] });
  if (want && existing.length === 0) {
    await chrome.scripting.registerContentScripts([
      {
        id: AUTO_ID,
        matches: AUTO_MATCHES,
        js: ['auto.js', 'content.js'],
        runAt: 'document_idle',
        persistAcrossSessions: true,
      },
    ]);
  } else if (!want && existing.length > 0) {
    await chrome.scripting.unregisterContentScripts({ ids: [AUTO_ID] });
  }
}

function syncAuto(): Promise<void> {
  autoQueue = autoQueue.then(applyAuto).catch((err: unknown) => {
    console.error('[Tripwire background] Automatic scanning:', err);
  });
  return autoQueue;
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && 'autoScan' in changes) void syncAuto();
});
chrome.permissions.onRemoved.addListener(() => void syncAuto());
chrome.permissions.onAdded.addListener(() => void syncAuto());
chrome.runtime.onInstalled.addListener(() => void syncAuto());
chrome.runtime.onStartup.addListener(() => void syncAuto());

// [Ember, 8 Dec 2026] Sir's order: one scan and it stays put. A click makes Tripwire
// follow that tab: on every page the tab loads afterwards (product, cart, checkout) the
// panel opens and checks again, with no second click. It stops when the buyer presses
// the cross, or the tab is closed. The list lives in the session store, so it outlives
// the worker's naps and ends with the browser. Following needs leave to read the next
// page: the click's own grant covers the same site; another site needs the "all sites"
// permission from Settings, and without it Tripwire stops following there, quietly.
const FOLLOW_KEY = 'followTabs';
let followQueue: Promise<void> = Promise.resolve();

async function followed(): Promise<number[]> {
  const stored = await chrome.storage.session.get(FOLLOW_KEY);
  const list: unknown = stored[FOLLOW_KEY];
  return Array.isArray(list) ? list.filter((x): x is number => typeof x === 'number') : [];
}

function setFollow(tabId: number, on: boolean): Promise<void> {
  followQueue = followQueue
    .then(async () => {
      const list = await followed();
      const rest = list.filter((id) => id !== tabId);
      await chrome.storage.session.set({ [FOLLOW_KEY]: on ? [...rest, tabId] : rest });
      // [Ember, 8 Dec 2026] Job done, nothing kept: when the last followed tab ends, the
      // readings of this browsing session (countdowns, prices, stock, records) go too.
      if (!on && rest.length === 0 && list.length > 0) {
        const all = Object.keys(await chrome.storage.session.get(null));
        await chrome.storage.session.remove(
          all.filter((k) => k.startsWith('tripwire_') || k === 'beamHosts' || k === 'capsuleAt'),
        );
      }
    })
    .catch(() => undefined);
  return followQueue;
}

chrome.tabs.onRemoved.addListener((tabId) => void setFollow(tabId, false));

chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== 'complete') return;
  void followQueue.then(followed).then(async (list) => {
    if (!list.includes(tabId)) return;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
      await chrome.tabs.sendMessage(tabId, { type: 'FOLLOW_OPEN' } satisfies ExtensionMessage);
    } catch {
      await setFollow(tabId, false); // no leave to read this page
    }
  });
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender) => {
  if (message.type === 'FOLLOW_STOP' && sender.tab?.id !== undefined)
    void setFollow(sender.tab.id, false);
  return false;
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab.id) return;
  const tabId = tab.id;

  // Inject the content script on demand (activeTab permission)
  chrome.scripting
    .executeScript({
      target: { tabId },
      files: ['content.js'],
    })
    .then(async () => {
      // Followed first, so a click that closes an open panel ends with it unfollowed.
      await setFollow(tabId, true);
      // Toggle: send a scan request message to the content script
      void chrome.tabs.sendMessage(tabId, { type: 'SCAN_REQUEST' } satisfies ExtensionMessage);
    })
    .catch((err: unknown) => {
      // [Ember, 8 Dec 2026] Sir's screenshot: clicked on chrome://extensions, Tripwire
      // logged an error and its card grew an "Errors" button. The browser's own pages,
      // the Web Store and the like cannot be read by any extension: that is not a fault.
      // The toolbar says so, quietly, and nothing is logged.
      if (
        /cannot access|cannot be scripted|extensions gallery|chrome:\/\/|edge:\/\//i.test(
          String(err),
        )
      ) {
        void chrome.action.setBadgeBackgroundColor({ tabId, color: '#8E8E93' });
        void chrome.action.setBadgeText({ tabId, text: '–' });
        void chrome.action.setTitle({
          tabId,
          title: "Tripwire cannot check this page: it is one of the browser's own.",
        });
        return;
      }
      console.error('[Tripwire background] Failed to inject content script:', err);
    });
});

// [Ember] Classification requests from the content script: the worker makes the
// call so the proxy sees the extension's own origin.
chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  if (message.type !== 'CLASSIFY') return false;
  void callProxy(message.candidates).then(sendResponse);
  return true; // keep the channel open for the async reply
});

// [Ember, 1 Dec 2026] The evidence pack: Granite's summary, and a picture of the tab.
// The picture uses the activeTab grant the shopper gave by clicking Tripwire; it goes
// straight back to the page's own report and is never sent anywhere.
chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender, sendResponse) => {
  if (message.type === 'REPORT') {
    void callReport(message.facts.slice(0, 15).map((f) => f.slice(0, 300))).then(sendResponse);
    return true;
  }
  // [Ember, 6 Dec 2026] The verdict sentence, from the brief's rows.
  if (message.type === 'VERDICT') {
    void callVerdict(message.facts.slice(0, 6).map((f) => f.slice(0, 200))).then(sendResponse);
    return true;
  }
  if (message.type === 'BUYERS') {
    void callBuyers(message.reviews.slice(0, 40).map((r) => r.slice(0, 300))).then(sendResponse);
    return true;
  }
  if (message.type === 'OPEN_OPTIONS') {
    void chrome.runtime.openOptionsPage();
    return false;
  }
  if (message.type === 'DOMAIN_AGE') {
    // undefined cannot cross the message channel: "unknown" stands for it.
    void callDomainAge(message.domain).then((t) => {
      sendResponse(t ?? 'unknown');
    });
    return true;
  }
  if (message.type === 'CAPTURE') {
    const windowId = sender.tab?.windowId;
    if (windowId === undefined) {
      sendResponse(null);
      return false;
    }
    chrome.tabs
      .captureVisibleTab(windowId, { format: 'jpeg', quality: 80 })
      .then((dataUrl) => {
        sendResponse(dataUrl);
      })
      .catch(() => {
        sendResponse(null);
      });
    return true;
  }
  return false;
});

// Set badge when a scan result arrives
chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender) => {
  if (message.type !== 'SCAN_RESULT') return;
  const tabId = sender.tab?.id;
  if (!tabId) return;

  const count = message.result.findings.length;
  const band = message.result.trustBand;

  // [Ember] Brief §6.7: red for Manipulative, amber otherwise, no badge with nothing found.
  // [Ember, 8 Dec 2026] The score is now the average of every area, so a page with three
  // tricks can still read "Mostly clear"; the badge counts what was found whatever the band.
  const show = count > 0;
  void chrome.action.setBadgeText({ tabId, text: show ? String(count) : '' });
  if (show) {
    void chrome.action.setBadgeBackgroundColor({
      tabId,
      color: band === 'manipulative' ? '#FF3B30' : '#FF9500',
    });
  }
});

export {};
