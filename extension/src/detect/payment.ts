// Tripwire – detect/payment.ts
// [Ember, 1 Dec 2026] The payment check (Sir's order, 1 Dec 2026). Where the money and
// the card details would go, read from the page's markup on this device:
//   - card boxes on a page that is not encrypted, or in a form that sends them to an
//     unencrypted address or to another site that is not a known payment company;
//   - which known payment company handles the card (Stripe, PayPal, Adyen, …);
//   - payment by methods that cannot be reversed: third-party gift cards,
//     cryptocurrency, bank wire and money-transfer services;
//   - boxes a shop should never ask for: the code your bank texts you, a card PIN, a
//     Social Security, National Insurance or passport number;
//   - program files and remote-access tools offered on a shop page.
// Tripwire never reads what is typed: only labels, names and addresses in the markup.
import type { SafetyNote } from './siteCheck.js';
import { isLocalHost, splitHost } from './siteCheck.js';
import { hiddenByMarkup } from '../visibility.js';

// ── Fields ───────────────────────────────────────────────────────────────────

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** The words a field is known by: its label, name, id, placeholder and autocomplete. */
export function fieldWords(f: Field): string {
  const doc = f.ownerDocument;
  const parts = [
    f.getAttribute('name'),
    f.id,
    f.getAttribute('placeholder'),
    f.getAttribute('aria-label'),
    f.getAttribute('autocomplete'),
  ];
  for (const l of Array.from(f.labels ?? [])) parts.push(l.textContent);
  const by = f.getAttribute('aria-labelledby');
  if (by) for (const id of by.split(/\s+/)) parts.push(doc.getElementById(id)?.textContent ?? '');
  return parts
    .filter((p): p is string => typeof p === 'string')
    .join(' ')
    .replace(/[_-]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function fields(doc: Document): Field[] {
  return Array.from(doc.querySelectorAll<Field>('input, select, textarea')).filter(
    (f) =>
      !(f instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'image'].includes(f.type)),
  );
}

const CARD_WORDS =
  /\b(card ?(number|no)|cc ?(number|num)|credit card|debit card|cvv|cvc|csc|security code|expiry|expiration|exp ?(date|month|year)|name on card)\b/i;

/** The card-number, expiry and security-code boxes on the page itself. */
export function cardFields(doc: Document): Field[] {
  return fields(doc).filter((f) => {
    const ac = (f.getAttribute('autocomplete') ?? '').toLowerCase();
    return ac.startsWith('cc-') || CARD_WORDS.test(fieldWords(f));
  });
}

// ── Where the card goes ──────────────────────────────────────────────────────

interface Processor {
  name: string;
  hosts: string[];
}

const PROCESSORS: Processor[] = [
  { name: 'Stripe', hosts: ['stripe.com', 'stripe.network'] },
  { name: 'PayPal', hosts: ['paypal.com', 'paypalobjects.com', 'paypal.cn'] },
  { name: 'Braintree', hosts: ['braintreegateway.com', 'braintree-api.com'] },
  { name: 'Adyen', hosts: ['adyen.com', 'adyenpayments.com'] },
  { name: 'Checkout.com', hosts: ['checkout.com'] },
  { name: 'Square', hosts: ['squareup.com', 'squarecdn.com'] },
  { name: 'Klarna', hosts: ['klarna.com', 'klarnacdn.net', 'klarnaservices.com'] },
  { name: 'Afterpay', hosts: ['afterpay.com', 'clearpay.co.uk'] },
  { name: 'Affirm', hosts: ['affirm.com'] },
  { name: 'Shop Pay', hosts: ['shop.app', 'shopifycs.com', 'pay.shopify.com'] },
  { name: 'Google Pay', hosts: ['pay.google.com'] },
  { name: 'Apple Pay', hosts: ['apple-pay-gateway.apple.com', 'applepay.cdn-apple.com'] },
  { name: 'Authorize.net', hosts: ['authorize.net'] },
  { name: 'Worldpay', hosts: ['worldpay.com', 'access.worldpay.com'] },
  { name: 'Mollie', hosts: ['mollie.com'] },
  { name: 'Razorpay', hosts: ['razorpay.com'] },
  { name: 'Paddle', hosts: ['paddle.com'] },
  { name: 'Amazon Pay', hosts: ['payments.amazon.com', 'pay.amazon.com'] },
  { name: 'Global Payments', hosts: ['globalpay.com', 'realexpayments.com'] },
  { name: 'Opayo', hosts: ['opayo.co.uk', 'sagepay.com'] },
  { name: 'Cybersource', hosts: ['cybersource.com'] },
  { name: 'bKash', hosts: ['bka.sh', 'bkash.com'] },
  { name: 'SSLCommerz', hosts: ['sslcommerz.com'] },
];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function under(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** Known payment companies whose code or frames this page loaded. */
export function processorsIn(addresses: string[]): string[] {
  const found = new Set<string>();
  for (const url of addresses) {
    const h = hostOf(url);
    if (!h) continue;
    for (const p of PROCESSORS) if (p.hosts.some((d) => under(h, d))) found.add(p.name);
  }
  return [...found];
}

function processorFor(host: string): string | null {
  return PROCESSORS.find((p) => p.hosts.some((d) => under(host, d)))?.name ?? null;
}

/** Same site: the same registrable name, so shop.example.com and example.com match. */
function sameSite(a: string, b: string): boolean {
  return splitHost(a).domain === splitHost(b).domain;
}

// ── Methods and boxes a shop should never need ───────────────────────────────

const GIFT_CARD_PAY =
  /\b(pay(ment)?|paying)\b[^.]{0,60}\b(itunes|apple|google ?play|steam|razer gold|vanilla|xbox|playstation|psn) gift ?cards?\b|\b(itunes|google ?play|steam|razer gold|vanilla) (gift )?cards? (only|accepted|number|code|pin)\b/i;
const CRYPTO_PAY =
  /\b(pay(ment)?|paying|send|accept(ed|s)?)\b[^.]{0,40}\b(bitcoin|btc|usdt|tether|ethereum|eth|crypto(currency)?|litecoin|ltc|binance pay)\b|\b(bitcoin|btc|usdt|eth) (wallet )?address\b/i;
const WIRE_PAY =
  /\b(western union|moneygram|wire transfer|zelle|cash ?app|bank transfer only|pay by bank transfer only|remitly|worldremit)\b/i;
const BTC_ADDRESS =
  /\b(bc1[a-z0-9]{25,59}|[13][a-km-zA-HJ-NP-Z1-9]{25,34}|0x[a-fA-F0-9]{40}|T[A-Za-z1-9]{33})\b/;

const OTP_WORDS =
  /\b(one ?time (pass(word|code)?|code|pin)|otp|verification code|security code (we|that was) (sent|texted)|code (we|that was) (sent|texted)|sms code|text(ed)? code|3d ?secure code)\b/i;
const ID_WORDS =
  /\b(social security|ssn|national insurance|ni number|nino|passport (number|no)|national id|nid number|aadhaar|mother'?s maiden name|card pin|atm pin|pin code of (your|the) card|online banking password|bank (login|password))\b/i;

const PROGRAM_FILE = /\.(exe|scr|msi|bat|cmd|vbs|jar|ps1|apk|pif|hta)$/i;
const REMOTE_TOOLS =
  /\b(anydesk|teamviewer|ultraviewer|rustdesk|screenconnect|connectwise control|supremo|quick ?assist|logmein|splashtop|aeroadmin|ammyy|remote ?pc|airdroid)\b/i;

/** Visible text nodes, with the element that holds each. */
function texts(doc: Document): { text: string; el: Element }[] {
  const out: { text: string; el: Element }[] = [];
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!el || t.length < 3 || el.closest('script, style, noscript, template, textarea')) continue;
    if (hiddenByMarkup(el)) continue;
    out.push({ text: t, el });
  }
  return out;
}

/** The block of text around an element, for phrases split across tags. */
function blockText(el: Element): string {
  const block = el.closest('p, li, label, td, dd, dt, h1, h2, h3, h4, h5, h6') ?? el;
  return block.textContent.replace(/\s+/g, ' ').trim().slice(0, 400);
}

export interface PaymentCheck {
  notes: SafetyNote[];
  /** The card boxes on the page itself: the guard watches these for focus. */
  cards: Field[];
  /** Known payment companies the page loaded. */
  processors: string[];
}

export function checkPayment(
  doc: Document,
  where: { host: string; protocol: string },
  addresses: string[],
  isShop: boolean,
): PaymentCheck {
  const notes: SafetyNote[] = [];
  const host = where.host.toLowerCase();
  const local = isLocalHost(host.replace(/^www\./, ''));
  const cards = cardFields(doc).filter((f) => !hiddenByMarkup(f));
  const processors = processorsIn(addresses);
  const all = fields(doc).filter((f) => !hiddenByMarkup(f));

  // 1. Card boxes on an unencrypted page, or sent somewhere they should not go.
  if (cards.length > 0) {
    if (where.protocol === 'http:' && !local) {
      notes.push({
        id: 'pay-http',
        level: 'warning',
        title: 'Card boxes on a page that is not encrypted',
        line: 'Card details typed here would travel in the clear, readable on the way. A real checkout is always https.',
        els: cards,
      });
    }
    const forms = new Set(cards.map((f) => f.form).filter((f): f is HTMLFormElement => f !== null));
    for (const form of forms) {
      const raw = form.getAttribute('action');
      if (!raw || raw.startsWith('#') || /^javascript:/i.test(raw)) continue;
      let action: URL;
      try {
        action = new URL(raw, doc.baseURI);
      } catch {
        continue;
      }
      const to = action.hostname.toLowerCase();
      if (action.protocol === 'http:' && !isLocalHost(to)) {
        notes.push({
          id: 'pay-form-http',
          level: 'warning',
          title: 'The card form sends to an unencrypted address',
          line: `Pressing pay would send the card details to ${action.host} without encryption.`,
          els: [form],
        });
      } else if (to && !sameSite(to, host) && !processorFor(to) && !local) {
        notes.push({
          id: 'pay-form-elsewhere',
          level: 'warning',
          title: `Card details go to ${splitHost(to).domain}, not this site`,
          line: `The form sends what you type to ${to}, which is not ${splitHost(host).domain} and not a payment company Tripwire knows.`,
          els: [form],
        });
      }
    }
    if (processors.length === 0) {
      notes.push({
        id: 'pay-own-boxes',
        level: 'info',
        title: 'Card details are typed into the shop’s own page',
        line: 'Tripwire found no known payment company on this page. Many shops are fine this way, but a card company’s own window is safer.',
        els: cards,
      });
    }
  }
  if (processors.length > 0 && (cards.length > 0 || isShop)) {
    notes.push({
      id: 'pay-processor',
      level: 'ok',
      title: `Payment handled by ${listNames(processors)}`,
      line: 'This page loads a known payment company, which keeps card numbers away from the shop. It doesn’t vouch for the shop itself.',
      els: [],
    });
  }

  // 2. Boxes a shop never needs: the bank's text code, a PIN, an identity number.
  const otp = all.filter(
    (f) => f.getAttribute('autocomplete') === 'one-time-code' || OTP_WORDS.test(fieldWords(f)),
  );
  const loginPage = all.some((f) => f instanceof HTMLInputElement && f.type === 'password');
  if (otp.length > 0 && (cards.length > 0 || isShop) && !loginPage) {
    notes.push({
      id: 'pay-otp',
      level: 'warning',
      title: 'Asks for the code your bank texts you',
      line: 'Your bank asks for that code in its own window, never in a box on the shop’s page. Anyone with it can approve a payment as you.',
      els: otp,
    });
  }
  const ids = all.filter((f) => ID_WORDS.test(fieldWords(f)));
  if (ids.length > 0 && (cards.length > 0 || isShop)) {
    notes.push({
      id: 'pay-id',
      level: 'warning',
      title: 'Asks for an identity number or PIN',
      line: 'A shop has no need for your Social Security or National Insurance number, passport number or card PIN to take a payment.',
      els: ids,
    });
  }

  // 3. Methods that cannot be reversed, read from the page's words.
  if (isShop || cards.length > 0) {
    const words = texts(doc);
    const hit = (re: RegExp): Element[] => {
      const out: Element[] = [];
      for (const w of words) {
        if (!re.test(w.text) && !re.test(blockText(w.el))) continue;
        const el = w.el.closest('p, li, label, td, dd, dt, h1, h2, h3, h4, h5, h6') ?? w.el;
        if (!out.includes(el)) out.push(el);
        if (out.length === 5) break;
      }
      return out;
    };
    const gift = hit(GIFT_CARD_PAY);
    if (gift.length > 0) {
      notes.push({
        id: 'pay-giftcard',
        level: 'warning',
        title: 'Takes payment in gift cards',
        line: 'Paying with another company’s gift card (Apple, Google Play, Steam) is the classic scam payment: it can’t be traced or refunded.',
        els: gift,
      });
    }
    const crypto = hit(CRYPTO_PAY);
    const wallet = words.filter((w) => BTC_ADDRESS.test(w.text)).map((w) => w.el);
    if (crypto.length > 0 || wallet.length > 0) {
      notes.push({
        id: 'pay-crypto',
        level: 'caution',
        title: 'Takes payment in cryptocurrency',
        line: 'A crypto payment can’t be reversed or disputed with your bank if the order never arrives.',
        els: [...crypto, ...wallet].slice(0, 5),
      });
    }
    const wire = hit(WIRE_PAY);
    if (wire.length > 0) {
      notes.push({
        id: 'pay-wire',
        level: 'caution',
        title: 'Asks for a bank or money transfer',
        line: 'Money sent by wire, Zelle or a transfer service is hard to get back. A card payment gives you a chargeback if the goods never come.',
        els: wire,
      });
    }

    // 4. Program files and remote-access tools on a shop page.
    const programs = Array.from(doc.querySelectorAll('a[href]')).filter((a) => {
      if (hiddenByMarkup(a)) return false;
      let path = '';
      try {
        path = new URL(a.getAttribute('href') ?? '', doc.baseURI).pathname;
      } catch {
        return false;
      }
      return (
        PROGRAM_FILE.test(path) ||
        (a.hasAttribute('download') && PROGRAM_FILE.test(a.getAttribute('download') ?? ''))
      );
    });
    if (programs.length > 0) {
      const first = programs[0]?.getAttribute('href') ?? '';
      const name = first.split(/[?#]/)[0]?.split('/').pop() ?? 'a file';
      notes.push({
        id: 'pay-program',
        level: 'warning',
        title: `Offers a program to download (${name})`,
        line: 'A shop has no reason to ask you to install software. Programs from a shop page are a common way to take over a computer.',
        els: programs.slice(0, 5),
      });
    }
    const remote = hit(REMOTE_TOOLS);
    if (remote.length > 0) {
      const tool =
        REMOTE_TOOLS.exec(remote.map((e) => blockText(e)).join(' '))?.[1] ?? 'a remote-access tool';
      notes.push({
        id: 'pay-remote',
        level: 'warning',
        title: `Mentions ${tool}, a remote-access tool`,
        line: 'Tools like this hand control of your computer to someone else. No shop needs it to take an order or a refund.',
        els: remote,
      });
    }
  }
  return { notes, cards, processors };
}

function listNames(names: string[]): string {
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}
