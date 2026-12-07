// [Ember, 6 Dec 2026] Step 14: fixes from the field test on live sites, each test built
// from the markup that raised the false alarm (a hotel booking page, a computer maker's
// shop, a news article, two marketplaces and a shop that came back empty).
import { beforeEach, describe, expect, it } from 'vitest';
import { detectFakeUrgency } from '../extension/src/detect/fakeUrgency.js';
import { detectDisguisedAds, WAY_OUT } from '../extension/src/detect/tricks.js';
import { isBlockedPage } from '../extension/src/detect/blocked.js';
import { looksLikeShop, trustPages } from '../extension/src/detect/siteCheck.js';

beforeEach(() => {
  document.title = 'Shop';
  document.body.innerHTML = '';
});

describe('a clock is not a countdown', () => {
  it("leaves a hotel's check-in and check-out times alone", () => {
    document.body.innerHTML = `<section><h3>Check-in</h3><div class="b99b6ef58f">From 3:00 PM</div>
      <p>Guests are required to show a photo ID and credit card at check-in.</p></section>
      <section><h3>Check-out</h3><div class="b99b6ef58f">Until 12:00 PM</div></section>
      <p>Check-in at The Savoy is from 15:00, and check-out is until 12:00.</p>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it("leaves a video's length alone", () => {
    document.body.innerHTML = `<figure><button aria-label="Play video"></button><span class="duration">1:25</span>
      <figcaption>Watch: the moment the result was announced</figcaption></figure>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it('leaves the stated end of a sale alone', () => {
    document.body.innerHTML = `<div class="sale"><b>Sale ends</b> <span>Dec 13, 11:59 EST</span></div>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it("leaves a model car's scale alone", () => {
    document.body.innerHTML = `<a><h3>1:43 Alloy 3 Doors Open HUAYRA Die Cast Model Race Car Toy with Pullback Action</h3>
      <span>C$4.59</span><span>New shoppers only</span></a>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it('still finds a countdown that sits beside a deadline', () => {
    document.body.innerHTML = `<div id="countdown-wrapper"><span class="cd-text"><strong>Sale ends in</strong> — hurry</span>
      <span id="countdown-timer">14:59</span></div>
      <p class="hold">Your basket is reserved for <b>09:59</b></p>`;
    const found = detectFakeUrgency(document).map((c) => c.evidence[0]);
    expect(found).toContain('countdown-pattern:14:59');
    expect(found).toContain('countdown-pattern:09:59');
  });
});

describe('urgency wording in prose is not pressure', () => {
  it('leaves a legal footnote that says "limited time" alone', () => {
    document.body.innerHTML = `<p>New subscribers only. $11.99/month after trial. Offer is available for new Apple Music subscribers with a new eligible device for a limited time only. Offer redemption for eligible audio devices requires connecting or pairing to an Apple device running the latest iOS or iPadOS. Offer redemption for Apple Watch requires connecting or pairing to an iPhone.</p>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it('leaves a news story about a deadline alone', () => {
    document.body.innerHTML = `<article><p>Eisenkot's declaration, hours before a deadline to gather the necessary support was due to expire, puts him on a path to forming a minority government, after days of talks with the ultra-Orthodox United Torah Judaism party and others.</p></article>`;
    expect(detectFakeUrgency(document)).toEqual([]);
  });

  it('still finds a short banner that says it', () => {
    document.body.innerHTML = `<div class="banner">Last chance: 40% off today only</div>`;
    expect(detectFakeUrgency(document)).toHaveLength(1);
  });
});

describe('a pop-up that lets you stay has a way out', () => {
  it.each(['Stay on Amazon.com', 'Keep shopping', 'Dismiss', 'No thanks', 'Confirm'])(
    '"%s"',
    (label) => {
      expect(WAY_OUT.test(label)).toBe(true);
    },
  );
  it.each(['Shop on Amazon.ca', 'Subscribe', 'Get 10% off'])('"%s" is not one', (label) => {
    expect(WAY_OUT.test(label)).toBe(false);
  });
});

describe('a page with nothing on it is not scored', () => {
  it("knows a marketplace's error page", () => {
    document.title = 'Error Page | eBay';
    document.body.innerHTML = `<h1>SORRY</h1><p>Something went wrong on our end</p><code>0.847f3a17.1796612500.ae75dbb8</code>
      <p>Please go back and try again.</p><footer>Copyright © 1995-2026 eBay Inc. All Rights Reserved.</footer>`;
    expect(isBlockedPage(document)).toBe(true);
  });

  it('knows a page that came back empty', () => {
    document.title = '';
    document.body.innerHTML = '<div id="app"></div><script>var boot = 1;</script>';
    expect(isBlockedPage(document)).toBe(true);
  });

  it('knows a shop that is down for maintenance, and a refusal for unusual traffic', () => {
    document.body.innerHTML = `<h1>We’re working on it.</h1><p>System maintenance is in progress.</p>
      <p>We’ve got our hands full at the moment, but we should be up and moving shortly.</p>`;
    expect(isBlockedPage(document)).toBe(true);
    document.body.innerHTML = `<h1>Unusual Traffic Detected</h1>
      <p>We have detected unusual activity from the IP address or connection you are using.</p>`;
    expect(isBlockedPage(document)).toBe(true);
  });

  it('leaves a short but real page alone', () => {
    document.body.innerHTML =
      '<h1>Candles</h1><p>Hand-poured soy wax candles, made in small batches in Leeds.</p><p>£14.00</p><button>Add to basket</button>';
    expect(isBlockedPage(document)).toBe(false);
  });
});

describe('an ordinary ad label is not a hidden ad', () => {
  it("leaves a news site's 10px label in strong contrast alone, and still proves a faint one", () => {
    document.body.innerHTML = `<aside><span style="font-size:10px;color:rgb(60,60,60)">Advertisement</span><a href="/ad">Offer</a></aside>
      <ul><li class="result"><span style="font-size:9px;color:rgb(225,225,225)">Sponsored</span><a href="/x">Best trainers</a></li></ul>`;
    const found = detectDisguisedAds(document);
    expect(found).toHaveLength(1);
    expect(found[0]?.evidence[0]).toContain('"Sponsored" in 9px');
  });
});

describe('a shop has its pages even while a pop-up covers them', () => {
  it('counts footer links the page marks aria-hidden under an open pop-up', () => {
    document.body.innerHTML = `<div aria-hidden="true"><button>Add to bag</button>
      <footer><a href="/returns">Returns</a><a href="/shipping">Shipping</a><a href="/privacy">Privacy</a>
      <a href="/terms">Terms</a><a href="/help">Help</a></footer></div>
      <div role="dialog"><input type="email"><button>Unlock 50% off</button><a href="#">No Thanks</a></div>`;
    expect([...trustPages(document)].sort()).toEqual([
      'contact',
      'privacy',
      'returns',
      'shipping',
      'terms',
    ]);
  });
});

describe('a link that says "check out" in a sentence is not a buy button', () => {
  it('does not make a video site a shop, and still knows a real button', () => {
    document.body.innerHTML = `<a href="/watch?v=1">Check out APTHCRY Socks! Use Code "SETH" for $10 OFF your first purchase! Check out the pod</a>`;
    expect(looksLikeShop(document, 'https://video.example/results?search_query=running')).toBe(
      false,
    );
    document.body.innerHTML = '<button>Check out</button>';
    expect(looksLikeShop(document, 'https://video.example/results')).toBe(true);
  });
});
