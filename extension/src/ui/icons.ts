// Tripwire – icons.ts
// Inline SVG icons in SF Symbols style, 1.5px stroke, rounded caps.
// One per pattern. Used by the panel (Phase 3).

export const icons = {
  /** fake_urgency – clock */
  fake_urgency: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M8 5v3.25l2 1.25" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** false_scarcity – flame */
  false_scarcity: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 14c-3 0-5-2-5-4.5 0-1.5 1-2.75 2-3.5 0 1.5 1 2 1.5 2C6 6 7 4.5 7 3c1.5 1 3 2.5 3 4.5 0 .5-.1 1-.3 1.5C10.5 8.5 11 8 11 7c1 1 1.5 2 1.5 3C12.5 12 10.5 14 8 14Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** hidden_costs – receipt */
  hidden_costs: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M4 2h8v12l-2-1.5-2 1.5-2-1.5L4 14V2Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6 6h4M6 9h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`,

  /** obstruction – door with a bar */
  obstruction: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="4" y="2" width="8" height="12" rx="1" stroke="currentColor" stroke-width="1.5"/>
    <path d="M2 14h12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
    <circle cx="11" cy="8" r="1" fill="currentColor"/>
  </svg>`,

  /** confirmshaming – speech bubble */
  confirmshaming: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M3 3h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H9l-3 2v-2H3a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** sneaking – checked box */
  sneaking: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="2.5" y="2.5" width="11" height="11" rx="2" stroke="currentColor" stroke-width="1.5"/>
    <path d="M5 8l2.5 2.5L11 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** price_bait – price tag [Ember, 30 Nov 2026] */
  price_bait: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M2.5 8.6V3.5a1 1 0 0 1 1-1h5.1a1 1 0 0 1 .7.3l4.4 4.4a1 1 0 0 1 0 1.4l-5.1 5.1a1 1 0 0 1-1.4 0L2.8 9.3a1 1 0 0 1-.3-.7Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="5.6" cy="5.6" r="1" fill="currentColor"/>
  </svg>`,

  /** tracker – eye [Ember, 1 Dec 2026] */
  tracker: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
    <circle cx="8" cy="8" r="2" stroke="currentColor" stroke-width="1.5"/>
  </svg>`,

  /** review – star [Ember, 1 Dec 2026] */
  review: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 2.25l1.7 3.6 3.9.5-2.85 2.7.7 3.9L8 11.1l-3.45 1.85.7-3.9L2.4 6.35l3.9-.5L8 2.25Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
  </svg>`,

  /** reject – a circle struck through, "no" [Ember, 1 Dec 2026] */
  reject: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5"/>
    <path d="M3.75 12.25l8.5-8.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
  </svg>`,

  /** trick_wording – arrows pointing both ways [Ember, 1 Dec 2026] */
  trick_wording: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** forced_continuity – repeat arrows [Ember, 1 Dec 2026] */
  forced_continuity: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M12.5 6.5A4.75 4.75 0 0 0 3.6 5.2M3.5 9.5a4.75 4.75 0 0 0 8.9 1.3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M3.25 2.5v2.75H6M12.75 13.5v-2.75H10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** disguised_ads – megaphone [Ember, 1 Dec 2026] */
  disguised_ads: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M2.5 6.25v3.5h2.25L10.5 13V3L4.75 6.25H2.5Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12.75 6a2.75 2.75 0 0 1 0 4M5.5 9.75 6.5 13.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** site warning – shield with a mark [Ember, 1 Dec 2026] */
  shieldAlert: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 1.75 13 3.5v3.75c0 3-2.1 5.3-5 6.5-2.9-1.2-5-3.5-5-6.5V3.5L8 1.75Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M8 5v3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="8" cy="10.5" r=".85" fill="currentColor"/>
  </svg>`,

  /** site reassurance – shield with a tick [Ember, 1 Dec 2026] */
  shieldOk: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M8 1.75 13 3.5v3.75c0 3-2.1 5.3-5 6.5-2.9-1.2-5-3.5-5-6.5V3.5L8 1.75Z" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="m5.75 7.75 1.6 1.6 3-3.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** information – circle with an i [Ember, 1 Dec 2026] */
  info: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M8 7.25V11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="8" cy="5" r=".85" fill="currentColor"/>
  </svg>`,

  /** payment – a card [Ember, 1 Dec 2026] */
  card: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect x="1.75" y="3.5" width="12.5" height="9" rx="1.75" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M1.75 6.5h12.5M4.5 10h2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** price history – a line over time [Ember, 1 Dec 2026] */
  history: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M2 13.5h12M2.5 10.5l3-3 2.5 2 5-5.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** brief, clear – a tick [Ember, 6 Dec 2026] */
  stateClear: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="m3.5 8.4 3 3 6-6.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`,

  /** brief, note – a dot [Ember, 6 Dec 2026] */
  stateNote: `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <circle cx="8" cy="8" r="3" fill="currentColor"/>
  </svg>`,
} as const;
