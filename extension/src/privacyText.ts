// Tripwire – privacyText.ts
// [Ember, 6 Dec 2026] What happens to the buyer's data, written once. The panel's
// "Your data" and the settings page's Privacy block both draw these four parts, so the
// two can never say different things.
export const PRIVACY: { sent: string; kept: string; never: string; optional: string } = {
  sent: 'Short snippets of the text Tripwire suspects (at most 25, 280 characters each), the heading nearby, the facts it measured, the summary lines and up to 40 reviews from the page go to IBM Granite through the proxy on this computer. Emails, phone numbers and long numbers are removed first, and a line that greets you by name is not sent.',
  kept: 'Countdowns and stock claims per page, prices per shop, each site’s score per visit and its public records for a week. That is in effect a record of the sites you checked. It stays in this browser, and Forget clears all of it.',
  never:
    'What you type into forms, page addresses, cookies, or the full page. Nothing reaches Tripwire’s makers: there is no account, no analytics and no server of ours.',
  optional:
    'When you click the Tripwire button, the site’s name alone (such as example.shop) goes through the proxy to the public domain registry and the Internet Archive. A “Look it up” link opens that site only when you click it.',
};

/** The heading each part is shown under, in the order they are read. */
export const PRIVACY_PARTS: { key: keyof typeof PRIVACY; title: string }[] = [
  { key: 'sent', title: 'Sent to Granite' },
  { key: 'kept', title: 'Kept on this device' },
  { key: 'never', title: 'Never sent' },
  { key: 'optional', title: 'Only when you ask' },
];
