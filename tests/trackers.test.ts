// [Ember, 1 Dec 2026] The tracker list (extension/src/detect/trackers.ts).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  addressesOnPage,
  consentPending,
  findTrackers,
  matchTracker,
} from '../extension/src/detect/trackers.js';

const shown = (): boolean => true;

describe('matchTracker', () => {
  it.each([
    ['https://static.hotjar.com/c/hotjar-123.js?sv=6', 'Hotjar', 'replay'],
    ['https://www.clarity.ms/tag/abc', 'Microsoft Clarity', 'replay'],
    ['https://connect.facebook.net/en_US/fbevents.js', 'Meta', 'ads'],
    ['https://www.facebook.com/tr?id=1&ev=PageView', 'Meta', 'ads'],
    ['https://www.googletagmanager.com/gtag/js?id=G-ABC123', 'Google Analytics', 'analytics'],
    ['https://www.googletagmanager.com/gtag/js?id=AW-99', 'Google Ads', 'ads'],
    ['https://www.googletagmanager.com/gtm.js?id=GTM-XYZ', 'Google Tag Manager', 'tags'],
    ['https://region1.google-analytics.com/g/collect?v=2', 'Google Analytics', 'analytics'],
    ['https://analytics.tiktok.com/i18n/pixel/events.js', 'TikTok', 'ads'],
    ['https://static.klaviyo.com/onsite/js/klaviyo.js', 'Klaviyo', 'ads'],
  ])('%s', (url, company, kind) => {
    expect(matchTracker(url)).toMatchObject({ company, kind });
  });

  it.each([
    'https://www.facebook.com/plugins/like.php', // a like button, not the pixel
    'https://cdn.shopify.com/s/files/1/theme.js',
    'https://fonts.googleapis.com/css2?family=Inter',
    'https://nothotjar.com/x.js', // a lookalike is not a subdomain
    'data:image/png;base64,AAAA',
  ])('leaves ordinary files alone: %s', (url) => {
    expect(matchTracker(url)).toBeNull();
  });
});

describe('findTrackers', () => {
  it('one row per company and kind, session recording first', () => {
    const out = findTrackers(
      [
        'https://www.googletagmanager.com/gtm.js?id=GTM-1',
        'https://connect.facebook.net/en_US/fbevents.js',
        'https://www.facebook.com/tr?id=1',
        'https://static.hotjar.com/c/hotjar-1.js',
        'https://script.hotjar.com/modules.js',
      ],
      'shop.example',
    );
    expect(out.map((t) => [t.company, t.kind])).toEqual([
      ['Hotjar', 'replay'],
      ['Meta', 'ads'],
      ['Google Tag Manager', 'tags'],
    ]);
    expect(out.map((t) => t.id)).toEqual(['trk-0', 'trk-1', 'trk-2']);
  });

  it("a company's own site is not a third party", () => {
    expect(
      findTrackers(
        ['https://www.facebook.com/tr?id=1', 'https://connect.facebook.net/x.js'],
        'www.facebook.com',
      ),
    ).toEqual([]);
  });
});

describe('the tracked page (fixtures/shop/tracking.html)', () => {
  it('reads the vendor tags from the markup', () => {
    const html = fs.readFileSync('fixtures/shop/tracking.html', 'utf8');
    document.documentElement.innerHTML = html.replace(/^<!DOCTYPE html>/i, '');
    const out = findTrackers(addressesOnPage(document), 'localhost');
    expect(out.map((t) => t.company)).toEqual([
      'Hotjar',
      'Meta',
      'Google Analytics',
      'Google Tag Manager',
    ]);
  });
});

describe('consentPending', () => {
  it('a floating cookie banner with an accept button is waiting', () => {
    document.body.innerHTML = `<main><p>Linen</p></main>
      <div style="position:fixed;bottom:0"><p>We use cookies for marketing.</p><button>Reject all</button><button>Accept all</button></div>`;
    expect(consentPending(document, shown)).toBe(true);
  });
  it('a known consent tool is found by its id', () => {
    document.body.innerHTML = `<div id="onetrust-banner-sdk"><p>This site uses cookies.</p><button>I Accept</button></div>`;
    expect(consentPending(document, shown)).toBe(true);
  });
  it('a hidden banner is not waiting', () => {
    document.body.innerHTML = `<div id="onetrust-banner-sdk"><p>This site uses cookies.</p><button>Accept</button></div>`;
    expect(consentPending(document, () => false)).toBe(false);
  });
  it('a cookie policy paragraph in the page is not a banner', () => {
    document.body.innerHTML = `<main><h2>Privacy</h2><p>We use cookies. <a href="/policy">Continue reading</a></p></main>`;
    expect(consentPending(document, shown)).toBe(false);
  });
  it('a banner with no accept button is not asking', () => {
    document.body.innerHTML = `<div style="position:fixed;bottom:0"><p>We use cookies.</p><a href="/policy">Learn more</a></div>`;
    expect(consentPending(document, shown)).toBe(false);
  });
});

// [Ember, 8 Dec 2026] The advert services that open new windows on a click.
describe('forced advert services', () => {
  const HOSTS: [string, string][] = [
    ['propellerads.com', 'PropellerAds'],
    ['monetag.com', 'Monetag'],
    ['adsterra.com', 'Adsterra'],
    ['exoclick.com', 'ExoClick'],
    ['popads.net', 'PopAds'],
    ['popcash.net', 'PopCash'],
    ['clickadu.com', 'Clickadu'],
    ['adcash.com', 'Adcash'],
    ['juicyads.com', 'JuicyAds'],
    ['trafficstars.com', 'TrafficStars'],
  ];

  it('each host matches its company, on the host and under it, as forced', () => {
    for (const [host, company] of HOSTS) {
      for (const url of [`https://${host}/a.js`, `https://cdn.${host}/tag.min.js`])
        expect(matchTracker(url), url).toMatchObject({ company, kind: 'ads', forced: true });
    }
  });

  it('a look-alike host does not match', () => {
    expect(matchTracker('https://notpopads.net.example.com/a.js')).toBeNull();
    expect(matchTracker('https://mypopads.net/a.js')).toBeNull();
  });

  it('the tracker found carries the flag; an ordinary advert pixel does not', () => {
    const found = findTrackers(
      ['https://cdn.popads.net/pop.js', 'https://connect.facebook.net/en_US/fbevents.js'],
      'kumo.example',
    );
    expect(found.find((t) => t.company === 'PopAds')?.forced).toBe(true);
    expect(found.find((t) => t.company === 'Meta')?.forced).toBeUndefined();
  });
});
