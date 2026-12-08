// Tripwire – privacyText.ts
// [Ember, 6 Dec 2026] What happens to the buyer's data, written once. The panel's
// "Your data" and the settings page's Privacy block both draw these parts, so the
// two can never say different things.
// [Ember, 8 Dec 2026] Sir's order: collect nothing, keep nothing after a scan, read
// nothing typed, and say what Tripwire uses. The code was changed to match (remembering
// is off until asked for; the public records are no longer written to disk; a field's
// value is never read), and this wording with it. PRIVACY.md is the long form, and
// tests/policy.test.ts holds both to the code.
export const PRIVACY: {
  sent: string;
  kept: string;
  never: string;
  optional: string;
  uses: string;
} = {
  sent: 'Short snippets of the text Tripwire suspects (at most 25, 280 characters each), the heading nearby, the facts it measured, the summary lines and up to 40 reviews from the page go to IBM Granite through the proxy on this computer. Emails, phone numbers and long numbers are removed first, and a line that greets you by name is not sent.',
  kept: 'Nothing about the sites you check. Only your settings are saved. While you shop, the readings the next page is compared with (countdowns, prices, stock claims, a site’s public records) are held in the browser’s memory; they go when you press the cross, close the tab or are away for five minutes, and always when the browser closes. Only if you switch on Remember across visits does each site’s score, its prices and its claims stay in this browser, and Forget clears all of it.',
  never:
    'What you type into a form is not read, even on this device. To close itself when you are away Tripwire notices that the pointer moved, never where, and listens to no keys. Page addresses, cookies and the full page are never sent. Nothing reaches Tripwire’s makers: there is no account, no analytics and no server of ours.',
  optional:
    'When you click the Tripwire button, the site’s name alone (such as example.shop) goes through the proxy to the public domain registry and the Internet Archive. A “Look it up” link opens that site only when you click it.',
  uses: 'Three browser permissions: the tab you click Tripwire on (activeTab), running its checks in that tab (scripting) and saving your settings (storage). Leave to read every site is asked for only if you turn on automatic checks. One model, IBM Granite, run by Ollama on this computer, or by IBM watsonx.ai if the proxy is set up for it. Two public records: the domain registry (rdap.org) and the Internet Archive.',
};

/** The heading each part is shown under, in the order they are read. */
export const PRIVACY_PARTS: { key: keyof typeof PRIVACY; title: string }[] = [
  { key: 'sent', title: 'Sent to Granite' },
  { key: 'kept', title: 'Kept on this device' },
  { key: 'never', title: 'Never read, never sent' },
  { key: 'optional', title: 'Only when you ask' },
  { key: 'uses', title: 'What Tripwire uses' },
];
