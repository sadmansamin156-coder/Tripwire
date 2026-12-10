// [Ember, 8 Dec 2026] The streaming check: what counts as a page to watch, and what it
// asks of the visitor. jsdom has no layout, so sizes are given to the functions.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  detectClickLayer,
  advertNote,
  detectFakeControls,
  linkNotes,
  looksLikeStream,
  outboundLinks,
  streamCost,
  streamFrauds,
  streamNote,
  type Layout,
} from '../extension/src/detect/stream.js';
import { merge, proofNote } from '../extension/src/merge.js';
import { buildBrief, localVerdict, type BriefInput } from '../extension/src/brief.js';
import { borrowedBrand, ownSite, streamAddress } from '../extension/src/detect/siteCheck.js';
import { hiddenByMarkup } from '../extension/src/visibility.js';
import { checkSafety } from '../extension/src/siteSafety.js';

const shown = (el: Element): boolean => !hiddenByMarkup(el);
const big = (): { width: number; height: number } => ({ width: 640, height: 360 });
const page = (title: string, body: string): void => {
  document.title = title;
  document.body.innerHTML = body;
};
const HERE = 'https://kumo.example/';

beforeEach(() => {
  page('', '');
});

describe('stream – a page there to be watched', () => {
  it('a video on a page titled "Watch Episode 4" is a stream, and free', () => {
    page('Watch Episode 4', '<h1>Episode 4</h1><video></video><p>Enjoy the show.</p>');
    const found = looksLikeStream(document, HERE, shown, big);
    expect(found?.player?.tagName).toBe('VIDEO');
    expect(streamCost(document, true, shown)).toEqual({ cost: 'free', price: null });
    expect(streamNote('free', null)?.title).toBe('A streaming page that asks nothing to watch');
  });

  it('the same page with a monthly price is paid, and the note quotes it', () => {
    page('Watch Episode 4', '<video></video><p>Plans from $7.99/month. Cancel any time.</p>');
    const got = streamCost(document, true, shown);
    expect(got).toEqual({ cost: 'paid', price: '$7.99 a month' });
    expect(streamNote(got.cost, got.price)).toMatchObject({
      id: 'site-stream',
      level: 'info',
      title: 'A paid streaming service: $7.99 a month',
    });
  });

  // Live test, YouTube: "Subscribe" to a channel costs nothing.
  it('a bare "Subscribe" button does not make a page paid', () => {
    page('Watch films', '<video></video><button>Subscribe</button><span>1.2M subscribers</span>');
    expect(streamCost(document, true, shown).cost).toBe('free');
    page('Watch films', '<video></video><button>Subscribe now</button>');
    expect(streamCost(document, true, shown).cost).toBe('paid');
  });

  it('"Sign in to watch" with no price is paid; no player and no ask is unknown', () => {
    page('Stream films', '<video></video><button>Sign in to watch</button>');
    expect(streamCost(document, true, shown)).toEqual({ cost: 'paid', price: null });
    page('Stream films', '<p>Films and series.</p>');
    expect(streamCost(document, false, shown).cost).toBe('unknown');
    expect(streamNote('unknown', null)).toBeNull();
  });

  it('a player with none of the words is not a stream: a product video', () => {
    page('Trail Jacket', '<h1>Trail Jacket</h1><video></video>');
    expect(looksLikeStream(document, 'https://shop.example/trail-jacket', shown, big)).toBeNull();
  });

  it('a small or a hidden player does not count', () => {
    page('Watch Episode 4', '<video></video>');
    expect(looksLikeStream(document, HERE, shown, () => ({ width: 200, height: 120 }))).toBeNull();
    page('Watch Episode 4', '<div hidden><video></video></div>');
    expect(looksLikeStream(document, HERE, shown, big)).toBeNull();
  });

  it('an embedded player and a named player box both count; the address can say it', () => {
    page('Kumo', '<iframe allowfullscreen></iframe>');
    expect(
      looksLikeStream(document, 'https://kumo.example/watch/1234', shown, big)?.player?.tagName,
    ).toBe('IFRAME');
    page('Anime online', '<div id="jwplayer-1"></div>');
    expect(looksLikeStream(document, HERE, shown, big)?.player?.id).toBe('jwplayer-1');
  });

  it('a catalogue with no player counts at four links to watch, not at three', () => {
    const link = (n: number): string => `<a href="/watch/${String(n)}">Episode ${String(n)}</a>`;
    page('Anime series', [1, 2, 3].map(link).join(''));
    expect(looksLikeStream(document, HERE, shown, big)).toBeNull();
    page('Anime series', [1, 2, 3, 4].map(link).join(''));
    expect(looksLikeStream(document, HERE, shown, big)).toEqual({ player: null });
  });

  it('none of the Demo Shop pages is a stream', () => {
    for (const name of ['product', 'cart', 'clean', 'reviews', 'jackets', 'checkout', 'deals']) {
      const html = readFileSync(join('fixtures', 'shop', `${name}.html`), 'utf-8');
      const doc = new DOMParser().parseFromString(html, 'text/html');
      expect(
        looksLikeStream(doc, `http://localhost:4173/${name}.html`, shown, big),
        name,
      ).toBeNull();
    }
  });
});

// [Ember, 8 Dec 2026] Sir's order: "real domain or not".
describe('stream – real address or not', () => {
  const at = (host: string, title = 'Watch', body = ''): ReturnType<typeof streamAddress> => {
    page(title, body);
    return streamAddress(document, host);
  };

  it("each listed service's own address is the real one, with www or a subdomain", () => {
    for (const [host, name] of [
      ['www.netflix.com', 'Netflix'],
      ['crunchyroll.com', 'Crunchyroll'],
      ['www.disneyplus.com', 'Disney+'],
      ['www.primevideo.com', 'Prime Video'],
      ['www.hulu.com', 'Hulu'],
      ['www.hbomax.com', 'HBO Max'],
      ['www.hidive.com', 'HIDIVE'],
      ['www.paramountplus.com', 'Paramount+'],
      ['www.peacocktv.com', 'Peacock'],
      ['tubitv.com', 'Tubi'],
      ['pluto.tv', 'Pluto TV'],
      ['watch.plex.tv', 'Plex'],
      ['tv.youtube.com', 'YouTube'],
      ['www.twitch.tv', 'Twitch'],
      ['vimeo.com', 'Vimeo'],
      ['www.funimation.com', 'Funimation'],
    ] as const) {
      expect(at(host), host).toMatchObject({
        id: 'site-real',
        level: 'ok',
        title: `This is ${name}'s own address`,
      });
    }
  });

  it('an address that borrows or imitates a name is not the real one', () => {
    for (const host of ['crunchyroll-free.to', 'netfl1x.com', 'netflix.com.watch-hd.example']) {
      expect(at(host), host).toBeNull(); // the address check's own warning speaks
      expect(borrowedBrand(host), host).not.toBeNull();
      expect(ownSite(host), host).toBeNull();
    }
  });

  it('a page that calls itself Netflix on another address is told so, at its place', () => {
    const note = at('watch-hd.example', 'Netflix', '<h1>Films</h1>');
    expect(note).toMatchObject({
      id: 'site-brand-claim',
      level: 'warning',
      title: 'Says it is Netflix, but this is not netflix.com',
    });
    const heading = at('watch-hd.example', 'Films', '<h1>Crunchyroll Official</h1>');
    expect(heading?.title).toBe('Says it is Crunchyroll, but this is not crunchyroll.com');
    expect(heading?.els[0]?.tagName).toBe('H1');
    expect(at('watch-hd.example', 'x', '<header><img alt="Hulu - watch free"></header>')?.id).toBe(
      'site-brand-claim',
    );
  });

  it('a page that only mentions a service does not claim to be it', () => {
    expect(at('news.example', 'The best shows on Netflix this month')?.id).toBe('site-unknown');
    expect(at('news.example', 'Netflixing: a memoir')?.id).toBe('site-unknown');
    expect(at('news.example', 'Films', '<p>Also on Netflix</p>')?.id).toBe('site-unknown');
  });

  it("one service's page naming another is not a claim: Hulu on Disney+", () => {
    expect(at('www.disneyplus.com', 'Hulu | Stream on Disney+')?.id).toBe('site-real');
  });

  it('an unlisted service is unknown, as information and never a warning', () => {
    expect(at('kumo-stream.example')).toMatchObject({ id: 'site-unknown', level: 'info' });
    expect(at('localhost')).toBeNull();
  });

  it('honest sites that share a common word are not accused: peacock, pluto, plex, max', () => {
    for (const host of ['peacock-prints.com', 'pluto-pillow.com', 'plex-systems.com', 'max.org'])
      expect(borrowedBrand(host), host).toBeNull();
  });
});

// [Ember, 8 Dec 2026] The two tricks, with the geometry given (jsdom lays nothing out).
describe('stream – the invisible layer over the player', () => {
  const PLAYER = { left: 100, top: 100, width: 600, height: 300 };
  /** A layout where `over` lies on top of the player with the box given. */
  const layout = (over: Element | null, box = PLAYER): Layout => ({
    boxOf: (el) => (el === over ? box : PLAYER),
    topAt: () => [...(over ? [over] : []), document.querySelector('video') as Element],
  });
  const find = (html: string, sel: string, box = PLAYER) => {
    page('Watch Episode 4', html);
    const player =
      document.querySelector('.player') ?? (document.querySelector('video') as Element);
    return detectClickLayer(
      document,
      player,
      'kumo.example',
      layout(document.querySelector(sel), box),
    );
  };

  it('a transparent linked layer over the player is found and proven, with what was measured', () => {
    const [c] = find(
      '<video></video><a href="https://win-prizes.example/go"><div id="trap" style="opacity:0"></div></a>',
      '#trap',
    );
    expect(c).toMatchObject({ pattern: 'disguised_ads', proof: true });
    expect(c?.evidence[0]).toBe(
      'PROOF: click-layer — covers 100% of the player, opacity 0, links to win-prizes.example',
    );
    expect(c?.el.tagName).toBe('VIDEO'); // the player is lit: the layer cannot be seen
    expect(proofNote(c?.evidence ?? [])).toBe(
      'Covers 100% of the player and is see-through; your first click goes to win-prizes.example',
    );
  });

  it('an empty layer with no link that takes the click is found when it is not the player’s own', () => {
    const [c] = find('<div><video></video></div><div id="trap" onclick="x()"></div>', '#trap');
    expect(c?.evidence[0]).toContain('see-through, takes the click');
    expect(proofNote(c?.evidence ?? [])).toContain('it takes your first click');
  });

  it('a click-to-pause layer beside the video in its own box is not one', () => {
    expect(
      find('<div><video></video><div id="pause" style="cursor:pointer"></div></div>', '#pause'),
    ).toEqual([]);
  });

  it("the player's own controls, inside it, are not a layer", () => {
    expect(
      find('<div class="player"><video></video><div id="ui" style="opacity:0"></div></div>', '#ui'),
    ).toEqual([]);
  });

  it('a visible "Skip intro" button over a corner is not one: it covers too little', () => {
    expect(
      find(
        '<video></video><a href="https://x.example/"><div id="skip" style="opacity:0"></div></a>',
        '#skip',
        {
          left: 560,
          top: 340,
          width: 120,
          height: 40,
        },
      ),
    ).toEqual([]);
  });

  it('a cookie banner over the page is not one: it has words and a background', () => {
    expect(
      find(
        '<video></video><div id="cookies" style="background-color: rgb(255, 255, 255); cursor:pointer">We use cookies</div>',
        '#cookies',
      ),
    ).toEqual([]);
  });

  it('a layer that links within the same site is not one', () => {
    expect(
      find(
        '<video></video><a href="https://www.kumo.example/next"><div id="t" style="opacity:0"></div></a>',
        '#t',
      ),
    ).toEqual([]);
  });
});

describe('stream – buttons that say Play and lead elsewhere', () => {
  const find = (html: string) => {
    page('Watch Episode 4', `<div class="player"><video></video></div>${html}`);
    return detectFakeControls(
      document,
      document.querySelector('.player'),
      'www.kumo.example',
      shown,
      big,
    );
  };

  it('"Watch in HD" to another site is found, one for each link, with words and destination', () => {
    const got = find(
      '<a href="https://hd-player.example/a">Watch in HD</a><a href="https://hd-player.example/b">Download</a>',
    );
    expect(got.map((c) => c.evidence[0])).toEqual([
      'PROOF: fake-control=Watch in HD → hd-player.example',
      'PROOF: fake-control=Download → hd-player.example',
    ]);
    expect(proofNote(got[0]?.evidence ?? [])).toBe(
      'Says "Watch in HD" and goes to hd-player.example',
    );
  });

  it('a picture of a play button, 48 px or more, with no words, counts', () => {
    expect(find('<a href="https://x.example/"><img alt="Play" src="p.png"></a>')).toHaveLength(1);
    page('Watch', '<a href="https://x.example/"><img alt="Play" src="p.png"></a>');
    expect(
      detectFakeControls(document, null, 'kumo.example', shown, () => ({ width: 24, height: 24 })),
    ).toEqual([]);
  });

  // Live test, Pluto TV: its app-store badges lead through an app link of its own.
  it('a store badge is not a play button, wherever its link goes', () => {
    expect(
      find(
        '<a href="https://plutotv.smart.link/x"><img alt="Get it on Google Play" src="g.png"></a>' +
          '<a href="https://plutotv.smart.link/x"><img alt="Download on the Apple App Store" src="a.png"></a>',
      ),
    ).toEqual([]);
  });

  it('the same words to the same site, to an app store or to a known service are not', () => {
    expect(
      find(
        '<a href="https://kumo.example/episode/5">Watch now</a><a href="https://cdn.kumo.example/e5">Play</a>' +
          '<a href="https://play.google.com/store/apps/details?id=kumo">Download</a>' +
          '<a href="https://www.netflix.com/title/1">Watch now</a>',
      ),
    ).toEqual([]);
  });

  it('other words to another site are an ordinary link; a control inside the player is its own', () => {
    expect(find('<a href="https://blog.example/">Read our review of the film</a>')).toEqual([]);
    page('Watch', '<div class="player"><video></video><a href="https://x.example/">Play</a></div>');
    expect(
      detectFakeControls(document, document.querySelector('.player'), 'kumo.example', shown, big),
    ).toEqual([]);
  });
});

describe('stream – the two tricks in the merged result', () => {
  it('each has its own title and the sentence written on the device, whatever Granite says', () => {
    page('Watch Episode 4', '<video></video><a href="https://hd-player.example/a">Watch in HD</a>');
    const [control] = detectFakeControls(document, null, 'kumo.example', shown, big);
    if (!control) throw new Error('no candidate');
    const result = merge(
      [control],
      [
        {
          id: control.id,
          pattern: 'disguised_ads',
          isDarkPattern: true,
          confidence: 0.9,
          explanation: 'This listing is a paid advert labelled too faintly to notice.',
        },
      ],
    );
    expect(result.findings[0]).toMatchObject({
      title: 'A Play button that leads elsewhere',
      explanation:
        "It is worded like one of the player's controls, but it is a link to another site.",
      band: 'high',
    });
  });
});

describe('stream – the frauds', () => {
  const ids = (html: string, cost: 'free' | 'paid' | 'unknown' = 'free'): string[] => {
    page('Watch Episode 4', `<video></video>${html}`);
    return streamFrauds(document, cost, shown).map((n) => n.id);
  };

  it('a card asked for on a free page, pointing at the card fields', () => {
    page(
      'Watch Episode 4',
      '<video></video><form><label>Card number <input name="cardnumber"></label></form>',
    );
    const [note] = streamFrauds(document, 'free', shown);
    expect(note).toMatchObject({
      id: 'pay-free-card',
      level: 'warning',
      title: 'Says it is free and asks for a card',
    });
    expect(note?.els[0]?.getAttribute('name')).toBe('cardnumber');
  });

  it("a paid service's own card form is not that; one that says free account is", () => {
    const form = '<form><input autocomplete="cc-number"></form>';
    expect(ids(form, 'paid')).toEqual([]);
    expect(ids(`<h2>Create your free account</h2>${form}`, 'paid')).toEqual(['pay-free-card']);
  });

  it('a "player update", notification bait and a virus alarm, each at its place', () => {
    page(
      'Watch Episode 4',
      '<video></video><p id="u">Please update your video player to continue.</p>' +
        '<p id="a">Click "Allow" to continue watching</p><p id="v">Warning! 3 viruses found on this device</p>',
    );
    const notes = streamFrauds(document, 'free', shown);
    expect(notes.map((n) => [n.id, n.els[0]?.id])).toEqual([
      ['site-fake-update', 'u'],
      ['site-allow-bait', 'a'],
      ['site-fake-alarm', 'v'],
    ]);
    expect(notes.every((n) => n.level === 'warning')).toBe(true);
  });

  it('ordinary words are not bait: cookies, an app update, a content warning', () => {
    expect(
      ids(
        '<p>Allow cookies to continue</p><p>Update your profile</p><p>Viewer discretion is advised</p>' +
          '<p>Install our app to watch offline</p>',
      ),
    ).toEqual([]);
  });

  it('hidden words are not read; none of this is found on the Demo Shop', () => {
    expect(ids('<p hidden>Click Allow to continue</p>')).toEqual([]);
    for (const name of ['product', 'cart', 'checkout', 'clean', 'reviews']) {
      document.documentElement.innerHTML = readFileSync(
        join('fixtures', 'shop', `${name}.html`),
        'utf-8',
      );
      expect(streamFrauds(document, 'unknown', shown), name).toEqual([]);
    }
  });
});

describe('stream – where the links go', () => {
  const link = (host: string, n = 1): string =>
    Array.from({ length: n }, (_, i) => `<a href="https://${host}/${String(i)}">x</a>`).join('');
  const boxOf = (el: Element): { top: number; height: number } =>
    el.tagName === 'VIDEO'
      ? { top: 100, height: 300 }
      : { top: el.closest('footer') ? 2000 : 450, height: 20 };

  it('counts the other sites, most linked first; same-site, mail and hidden links left out', () => {
    page(
      'Watch',
      `${link('b.example', 1)}${link('a.example', 3)}<a href="/next">n</a><a href="https://www.kumo.example/x">s</a>` +
        '<a href="mailto:x@y.example">m</a><a href="tel:123">t</a><div hidden><a href="https://c.example/">h</a></div>',
    );
    expect(outboundLinks(document, 'kumo.example', shown).map((s) => [s.domain, s.count])).toEqual([
      ['a.example', 3],
      ['b.example', 1],
      ['localhost', 1], // jsdom's own address stands in for the relative link's site
    ]);
  });

  it('the note comes at three sites beside the player, not at two, and not from the footer', () => {
    const notes = (html: string): string[] => {
      page('Watch', `<video></video>${html}`);
      return linkNotes(document, document.querySelector('video'), 'kumo.example', shown, boxOf).map(
        (n) => n.title,
      );
    };
    expect(notes(link('a.example') + link('b.example'))).toEqual([]);
    expect(notes(link('a.example', 2) + link('b.example') + link('c.example'))).toEqual([
      '4 links beside the player lead to 3 other sites',
    ]);
    expect(
      notes(`<footer>${link('a.example')}${link('b.example')}${link('c.example')}</footer>`),
    ).toEqual([]);
  });

  it('a link through a shortener is named, with or without a player', () => {
    page('Watch', `${link('bit.ly', 2)}${link('ouo.io')}`);
    const [note] = linkNotes(document, null, 'kumo.example', shown, boxOf);
    expect(note).toMatchObject({
      id: 'site-shortener',
      level: 'caution',
      title: '3 links hide where they go',
    });
    expect(note?.els).toHaveLength(3);
  });

  // [Ember, 10 Dec 2026] Audit: the list of sites was cut at eight before this note
  // looked, so a short link on a page with many other sites went unsaid.
  it('a short link is named on a page that links to nine other sites', () => {
    const many = Array.from({ length: 8 }, (_, i) => link(`ads${String(i)}.example`, 3)).join('');
    page('Watch', `${many}${link('bit.ly')}`);
    const notes = linkNotes(document, null, 'kumo.example', shown, boxOf);
    expect(notes.map((n) => n.id)).toEqual(['site-shortener']);
  });
});

// Live test, Netflix and Disney+: a front page with no player and few links.
describe("a known service's own address", () => {
  const at = (host: string) =>
    checkSafety(document, { host, protocol: 'https:', href: `https://${host}/` }, [], new Set());

  it('is a streaming page whatever it shows, and says whose address it is', () => {
    page('Netflix', '<h1>Unlimited films and more</h1><a href="/login">Sign In</a>');
    const got = at('www.netflix.com');
    expect(got.stream).not.toBeNull();
    expect(got.notes.map((n) => n.id)).toContain('site-real');
  });

  it('the same page at an address Tripwire does not know is not', () => {
    page('Films', '<h1>Unlimited films and more</h1><a href="/login">Sign In</a>');
    expect(at('films.example').stream).toBeNull();
  });
});

// Sir's field test, 8 Dec: a free film page, a press on the player, an advert, and not a
// word from Tripwire beforehand.
describe('adverts before the press', () => {
  const film = (): void => {
    const html = readFileSync(
      join(__dirname, '..', 'fixtures', 'shop', 'stream-film.html'),
      'utf-8',
    );
    document.documentElement.innerHTML = html.replace(/<!doctype[^>]*>/i, '');
  };
  it("a free page at an unknown address, its player another site's: said, with what was measured", () => {
    film();
    const note = advertNote(
      document,
      document.querySelector('iframe'),
      'lanternfilms.example',
      shown,
    );
    expect(note?.title).toBe('A press on the player may open an advert');
    expect(note?.line).toContain('the player belongs to another site, embed-host.example');
    expect(note?.line).toContain('the same film is offered from 3 servers');
    expect(note?.line).toContain('it calls itself "online free"');
    expect(note?.els).toEqual([document.querySelector('iframe')]);
  });

  // Sir's second test: the front page of the same kind of site, no player on it.
  it('a catalogue with no player says "this page", and points nowhere', () => {
    page(
      'HiFilms - Watch Free Movies Online',
      '<h1>What is hot?</h1><a href="/film/1">Tidefall</a>',
    );
    const note = advertNote(document, null, 'hifilms.example', shown);
    expect(note?.title).toBe('A press on this page may open an advert');
    expect(note?.line).toContain('it calls itself "watch free"');
    expect(note?.els).toEqual([]);
  });

  it('none of the three measured: nothing is said', () => {
    page('Watch Harbour Lights', '<h1>Harbour Lights</h1><video></video>');
    expect(
      advertNote(document, document.querySelector('video'), 'lanternfilms.example', shown),
    ).toBeNull();
  });

  it('a known service in the frame is not "another site"', () => {
    page(
      'Watch the talk',
      '<iframe src="https://www.youtube.com/embed/x" allowfullscreen></iframe>',
    );
    expect(
      advertNote(document, document.querySelector('iframe'), 'blog.example', shown),
    ).toBeNull();
  });
});

describe('a page to watch is worded as one', () => {
  const input = (over: Partial<BriefInput>): BriefInput =>
    ({
      isShop: false,
      off: [],
      safety: [],
      trackers: [],
      afterReject: 0,
      beforeConsent: false,
      findings: [],
      pending: 0,
      ...over,
    }) as BriefInput;

  it('the row is Player, not Pressure, and says what was looked for', () => {
    const rows = buildBrief(input({ stream: { cost: 'free' } }));
    const row = rows.find((r) => r.key === 'pressure');
    expect(row).toMatchObject({ label: 'Player', line: 'No hidden layer or false button found' });
    expect(buildBrief(input({})).find((r) => r.key === 'pressure')?.label).toBe('Pressure');
  });

  it('the verdict speaks of pressing play, never of buying or hurrying', () => {
    const ads = {
      id: 'site-ads-likely',
      level: 'caution',
      kind: 'site',
      title: 'A press on the player may open an advert',
    };
    const rows = buildBrief(input({ stream: { cost: 'free' }, safety: [ads] as never }));
    expect(localVerdict(rows, true)).toBe(
      'A press on the player may open an advert. Look before you press play.',
    );
    const tracked = buildBrief(
      input({
        stream: { cost: 'free' },
        trackers: [{ kind: 'analytics', company: 'Google Analytics' }] as never,
      }),
    );
    expect(localVerdict(tracked, true)).toBe(
      '1 tracker: Google Analytics. Nothing found on the player.',
    );
  });
});

// [Ember, 8 Dec 2026] Sir: "add more and also for e-commerce". Every name added that day,
// each at the address that answered for it.
describe('the names added on 8 Dec', () => {
  const ADDED: [string, string, boolean][] = [
    ['Max', 'max.com', true],
    ['Dailymotion', 'dailymotion.com', true],
    ['Roku', 'roku.com', true],
    ['Kanopy', 'kanopy.com', true],
    ['Hoopla', 'hoopladigital.com', true],
    ['MUBI', 'mubi.com', true],
    ['The Criterion Channel', 'criterionchannel.com', true],
    ['BritBox', 'britbox.com', true],
    ['Acorn TV', 'acorn.tv', true],
    ['discovery+', 'discoveryplus.com', true],
    ['ESPN', 'espn.com', true],
    ['DAZN', 'dazn.com', true],
    ['Fubo', 'fubo.tv', true],
    ['Sling TV', 'sling.com', true],
    ['Philo', 'philo.com', true],
    ['BBC', 'bbc.co.uk', true],
    ['ITV', 'itv.com', true],
    ['Channel 4', 'channel4.com', true],
    ['CBC', 'cbc.ca', true],
    ['Crave', 'crave.ca', true],
    ['Viki', 'viki.com', true],
    ['Bilibili', 'bilibili.com', true],
    ['iQIYI', 'iq.com', true],
    ['Shudder', 'shudder.com', true],
    ['AMC+', 'amcplus.com', true],
    ['Starz', 'starz.com', true],
    ['MGM+', 'mgmplus.com', true],
    ['Curiosity Stream', 'curiositystream.com', true],
    ['Internet Archive', 'archive.org', true],
    ['Kick', 'kick.com', true],
    ['Rumble', 'rumble.com', true],
    ['Hotstar', 'hotstar.com', true],
    ['ZEE5', 'zee5.com', true],
    ['Sony LIV', 'sonyliv.com', true],
    ['RetroCrush', 'retrocrush.tv', true],
    ['WeTV', 'wetv.vip', true],
    ['Viu', 'viu.com', true],
    ['Target', 'target.com', false],
    ['Wayfair', 'wayfair.com', false],
    ["Lowe's", 'lowes.com', false],
    ["Kohl's", 'kohls.com', false],
    ['Chewy', 'chewy.com', false],
    ['Newegg', 'newegg.com', false],
    ['B&H', 'bhphotovideo.com', false],
    ['Shopify', 'shopify.com', false],
    ['Wish', 'wish.com', false],
    ['Zalando', 'zalando.com', false],
    ['H&M', 'hm.com', false],
    ['Gap', 'gap.com', false],
    ['Old Navy', 'oldnavy.com', false],
    ["Levi's", 'levi.com', false],
    ['Under Armour', 'underarmour.com', false],
    ['Vans', 'vans.com', false],
    ['Patagonia', 'patagonia.com', false],
    ['Columbia', 'columbia.com', false],
    ['Timberland', 'timberland.com', false],
    ['Dr. Martens', 'drmartens.com', false],
    ['Birkenstock', 'birkenstock.com', false],
    ['UGG', 'ugg.com', false],
    ['Coach', 'coach.com', false],
    ['Michael Kors', 'michaelkors.com', false],
    ['Tiffany & Co.', 'tiffany.com', false],
    ['Cartier', 'cartier.com', false],
    ['Hermès', 'hermes.com', false],
    ['Burberry', 'burberry.com', false],
    ['Balenciaga', 'balenciaga.com', false],
    ['Versace', 'versace.com', false],
    ['Ralph Lauren', 'ralphlauren.com', false],
    ['Calvin Klein', 'calvinklein.com', false],
    ["Victoria's Secret", 'victoriassecret.com', false],
    ['Bath & Body Works', 'bathandbodyworks.com', false],
    ['Ulta', 'ulta.com', false],
    ['Walgreens', 'walgreens.com', false],
    ['CVS', 'cvs.com', false],
    ['Kroger', 'kroger.com', false],
    ['Staples', 'staples.com', false],
    ['Office Depot', 'officedepot.com', false],
    ['Dell', 'dell.com', false],
    ['HP', 'hp.com', false],
    ['ASUS', 'asus.com', false],
    ['Acer', 'acer.com', false],
    ['Sony', 'sony.com', false],
    ['LG', 'lg.com', false],
    ['Canon', 'canon.com', false],
    ['GoPro', 'gopro.com', false],
    ['Bose', 'bose.com', false],
    ['Garmin', 'garmin.com', false],
    ['Logitech', 'logitech.com', false],
    ['Razer', 'razer.com', false],
    ['Canadian Tire', 'canadiantire.ca', false],
    ['Shoppers Drug Mart', 'shoppersdrugmart.ca', false],
    ['Loblaws', 'loblaws.ca', false],
    ['Roots', 'roots.com', false],
    ['Aritzia', 'aritzia.com', false],
    ['Indigo', 'indigo.ca', false],
    ['Simons', 'simons.ca', false],
    ['Sport Chek', 'sportchek.ca', false],
    ['Mercado Libre', 'mercadolibre.com', false],
    ['Flipkart', 'flipkart.com', false],
    ['Rakuten', 'rakuten.com', false],
    ['Alibaba', 'alibaba.com', false],
    ['Otto', 'otto.de', false],
    ['MediaMarkt', 'mediamarkt.de', false],
    ['Boots', 'boots.com', false],
    ['Marks & Spencer', 'marksandspencer.com', false],
    ['Next', 'next.co.uk', false],
    ['Decathlon', 'decathlon.com', false],
    ['Carrefour', 'carrefour.com', false],
    ['StockX', 'stockx.com', false],
    ['GOAT', 'goat.com', false],
    ['Farfetch', 'farfetch.com', false],
    ['Net-a-Porter', 'net-a-porter.com', false],
    ['Fashion Nova', 'fashionnova.com', false],
    ['Gymshark', 'gymshark.com', false],
    ['Allbirds', 'allbirds.com', false],
    ['Warby Parker', 'warbyparker.com', false],
    ['Glossier', 'glossier.com', false],
    ['Klarna', 'klarna.com', false],
    ['Afterpay', 'afterpay.com', false],
    ['Stripe', 'stripe.com', false],
    ['Visa', 'visa.com', false],
    ['Mastercard', 'mastercard.com', false],
    ['American Express', 'americanexpress.com', false],
    ['UPS', 'ups.com', false],
    ['Canada Post', 'canadapost-postescanada.ca', false],
    ['Purolator', 'purolator.com', false],
  ];

  it('each is known at its own address, with and without www, and is no impostor', () => {
    expect(ADDED).toHaveLength(126);
    for (const [name, site, stream] of ADDED) {
      expect(ownSite(site)?.name, site).toBe(name);
      expect(ownSite(`www.${site}`)?.name, site).toBe(name);
      expect(ownSite(site)?.stream === true, site).toBe(stream);
      expect(borrowedBrand(site), site).toBeNull();
    }
  });

  it('a name worn at another address is noticed', () => {
    expect(borrowedBrand('wayfair-outlet.shop')?.brand.name).toBe('Wayfair');
    expect(borrowedBrand('gymshark-sale.top')?.brand.name).toBe('Gymshark');
    expect(borrowedBrand('dailymotion-free.xyz')?.brand.name).toBe('Dailymotion');
    expect(borrowedBrand('mastercard.com.secure-pay.top')?.brand.name).toBe('Mastercard');
    expect(borrowedBrand('target.com.deals-now.top')?.brand.name).toBe('Target');
  });

  it('an honest site whose name holds a common word is left alone', () => {
    for (const host of [
      'target-practice.com',
      'the-dell.co.uk',
      'patagonia-travel.com',
      'visa-guide.org',
      'decathlon-club.fr',
      'gap-year.org',
      'next-steps.co.uk',
      'coach-hire.co.uk',
      'roots-music.com',
      'boots-and-saddles.com',
      'columbia-river.org',
      'kick-boxing.club',
      'wish-list.app',
      'chewy-cookies.com',
    ])
      expect(borrowedBrand(host), host).toBeNull();
  });
});
