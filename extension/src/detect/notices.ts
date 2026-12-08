// Tripwire – detect/notices.ts
// [Ember, 8 Dec 2026] Sir's order: the caution signs a shop prints and a buyer does not
// look for. Two sorts are read from text the buyer can see: a notice the shop itself
// marks ("Warning:", "Caution:", "Important:", "Please note:", a warning sign), quoted
// in the shop's own words; and four terms of sale that cost money or the goods
// (a restocking fee, import duties left out, "sold as is", "does not ship to").
// Each is a site-check note that points at its place on the page, so one press takes
// the buyer to it. Nothing here is a trick and nothing changes the Trust Score: the
// shop said it; Tripwire makes sure it was seen. Returns ("final sale") are the
// delivery check's business.
import { hiddenByMarkup, isShown } from '../visibility.js';
import type { SafetyNote } from './siteCheck.js';

/** A notice the shop marked itself. The sign or the word comes first. */
const MARKED =
  /^\s*(?:[⚠⛔❗]️?\s*|(?:warning|caution|important|please note|attention)\s*[:!–-]\s*)\S/i;

const TERMS: { id: string; re: RegExp; title: (m: RegExpExecArray) => string; line: string }[] = [
  {
    id: 'restocking',
    re: /\b(?:(\d{1,2})\s?%\s+)?restocking fee(?:\s+of\s+(\d{1,2})\s?%)?/i,
    title: (m) => {
      const pct = m[1] ?? m[2];
      return pct ? `Restocking fee of ${pct}% on returns` : 'Restocking fee on returns';
    },
    line: 'Sending it back costs you part of the price. Count that in before you buy.',
  },
  {
    id: 'duties',
    re: /\b(?:customs|import)\s+(?:duties|duty|fees|taxes|charges)\b[^.]{0,60}\b(?:not included|may apply|your responsibility|responsibility of the (?:buyer|customer|recipient))|\bduties and taxes (?:are )?not included\b/i,
    title: () => 'Import duties are not included',
    line: 'The price here is not the whole cost: the courier may ask for more on delivery.',
  },
  {
    id: 'as-is',
    re: /\bsold as[- ]is\b|\bno warranty\b|\bwithout (?:a |any )?warranty\b/i,
    title: () => 'Sold as is, with no warranty',
    line: 'If it arrives faulty the shop does not promise to put it right. Read this before you pay.',
  },
  {
    id: 'no-ship',
    re: /\b(?:cannot|can't|can not|does not|doesn't|do not|unable to) (?:be )?(?:ship(?:ped)?|deliver(?:ed)?) to (?:your|this|the selected) (?:address|location|country|region|area)\b|\bnot available (?:for delivery )?in your (?:country|region|area|location)\b/i,
    title: () => 'May not ship to your address',
    line: 'The page says it cannot send this to where you are. Check before you add it to the basket.',
  },
];

const SKIP = 'script, style, noscript, template, nav, header, footer, a, button, option, label';
const MAX = 4;

/** The shop's own caution notices, each with the place it is printed. */
export function findNotices(
  doc: Document,
  shown: (el: Element) => boolean = isShown,
): SafetyNote[] {
  const marked: Element[] = [];
  const terms = new Map<string, { title: string; line: string; els: Element[] }>();
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el || el.closest(SKIP) || el.closest('tripwire-root')) continue;
    const text = (n.nodeValue ?? '').replace(/\s+/g, ' ').trim();
    if (text.length < 8) continue;
    // The notice is the sentence around the word: a bold "Warning:" sits in its paragraph.
    const box =
      /^(B|STRONG|EM|I|SPAN|U|MARK)$/.test(el.tagName) && el.parentElement ? el.parentElement : el;
    const whole = box.textContent.replace(/\s+/g, ' ').trim();
    if (whole.length > 320 || hiddenByMarkup(box) || !shown(box)) continue;
    // A marked notice is quoted whole, once; its words are not read again as terms.
    if (marked.some((m) => m.contains(box))) continue;
    if (MARKED.test(whole)) {
      marked.push(box);
      continue;
    }
    for (const t of TERMS) {
      const m = t.re.exec(text);
      if (!m) continue;
      const seen = terms.get(t.id) ?? { title: t.title(m), line: t.line, els: [] };
      if (!seen.els.includes(box)) seen.els.push(box);
      terms.set(t.id, seen);
    }
  }
  const notes: SafetyNote[] = [...terms].map(([id, t]) => ({
    id: `site-notice-${id}`,
    level: 'caution',
    title: t.title,
    line: t.line,
    els: t.els,
  }));
  marked.forEach((box, i) => {
    const words = box.textContent.replace(/\s+/g, ' ').trim();
    notes.push({
      id: `site-notice-${String(i + 1)}`,
      level: 'caution',
      title: `The shop's notice: "${words.length > 80 ? `${words.slice(0, 79).trimEnd()}…` : words}"`,
      line: 'The shop printed this itself. Read it where it stands on the page before you buy.',
      els: [box],
    });
  });
  return notes.slice(0, MAX);
}
