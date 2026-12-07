// Tripwire – blocked or error pages
// [Ember, 1 Dec 2026] Field test: four shops answered the headless browser with
// "Access Denied" or a security check, and Tripwire scored them 100, "Straightforward".
// A page with nothing to check gets no score: the panel says it could not check it.

const BLOCK_WORDS =
  /\b(access (to this (page|site) )?(has been |is )?denied|access to this site is not possible|request (was |has been )?blocked|blocked by (our|the) security service|are you a (robot|human)|verify (that )?you are (a )?human|checking (if the site connection is secure|your browser)|attention required|just a moment|403 forbidden|404 not found|page not found|service unavailable|too many requests|bad gateway|something went wrong|error page|unusual (traffic|activity)|maintenance)\b/i;

/** True when the page is a block, bot check or error page rather than a shop. */
export function isBlockedPage(doc: Document): boolean {
  // Text a reader sees: scripts and styles are left out (block pages carry big ones).
  let text = '';
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n && text.length <= 2500; n = walker.nextNode()) {
    if (n.parentElement?.closest('script, style, noscript, template')) continue;
    const piece = (n.nodeValue ?? '').trim();
    if (piece) text += ` ${piece}`;
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length > 2500) return false; // a real page that happens to mention "404"
  // [Ember, 6 Dec 2026] Field test: a page that came back empty (otto.de) and eBay's
  // "Something went wrong on our end" were both scored 100, "Nothing here looks wrong".
  // A page with next to nothing on it has nothing to check.
  if (text.length < 50) return true;
  // Second field run: Patagonia and Fnac were down for maintenance, and See Tickets
  // answered "Unusual Traffic Detected"; all three were scored 100.
  return BLOCK_WORDS.test(doc.title) || BLOCK_WORDS.test(text.slice(0, 1200));
}
