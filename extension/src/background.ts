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

chrome.action.onClicked.addListener((tab) => {
  if (!tab.id) return;
  const tabId = tab.id;

  // Inject the content script on demand (activeTab permission)
  chrome.scripting
    .executeScript({
      target: { tabId },
      files: ['content.js'],
    })
    .then(() => {
      // Toggle: send a scan request message to the content script
      void chrome.tabs.sendMessage(tabId, { type: 'SCAN_REQUEST' } satisfies ExtensionMessage);
    })
    .catch((err: unknown) => {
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

  // [Ember] Brief §6.7: red for Manipulative, amber for Some pressure, and no badge
  // at all for Straightforward.
  const show = count > 0 && band !== 'straightforward';
  void chrome.action.setBadgeText({ tabId, text: show ? String(count) : '' });
  if (show) {
    void chrome.action.setBadgeBackgroundColor({
      tabId,
      color: band === 'manipulative' ? '#FF3B30' : '#FF9500',
    });
  }
});

export {};
