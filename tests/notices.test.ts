// [Ember, 8 Dec 2026] The caution signs a shop prints and a buyer does not look for.
import { beforeEach, describe, expect, it } from 'vitest';
// jsdom has no layout: what is on screen is the browser tests' business.
import { findNotices } from '../extension/src/detect/notices.js';

beforeEach(() => {
  document.body.innerHTML = '';
});

const titles = (): string[] => findNotices(document, () => true).map((n) => n.title);

describe('the shop’s own caution notices', () => {
  it('quotes a notice the shop marked, and points at where it is printed', () => {
    document.body.innerHTML = `<main><h1>Trail lamp</h1>
      <p id="n" style="font-size:10px"><strong>Please note:</strong> the battery and charger are sold separately.</p></main>`;
    const [note] = findNotices(document, () => true);
    expect(note).toMatchObject({
      id: 'site-notice-1',
      level: 'caution',
      title: 'The shop\'s notice: "Please note: the battery and charger are sold separately."',
    });
    expect(note?.els).toEqual([document.getElementById('n')]);
  });

  it.each([
    ['⚠ This item is made to order and takes six weeks.', 'made to order'],
    ['WARNING: contains small parts, not for children under 3.', 'small parts'],
    ['Caution - colours differ from the photographs.', 'colours differ'],
    ['Important! Sizes run two sizes small.', 'two sizes small'],
  ])('reads the sign in "%s"', (text, part) => {
    document.body.innerHTML = `<p>${text}</p>`;
    expect(titles()).toHaveLength(1);
    expect(titles()[0]).toContain(part);
  });

  it('states the four terms of sale plainly', () => {
    document.body.innerHTML = `<section>
      <p>Returns are subject to a 15% restocking fee.</p>
      <p>Customs duties and taxes are not included in the price.</p>
      <p>This unit is sold as-is.</p>
      <p>This item cannot be shipped to your location.</p></section>`;
    expect(titles()).toEqual([
      'Restocking fee of 15% on returns',
      'Import duties are not included',
      'Sold as is, with no warranty',
      'May not ship to your address',
    ]);
  });

  it('quotes a marked notice once, and does not read its words again as terms', () => {
    document.body.innerHTML = `<p><strong>Please note:</strong> clearance items are sold as-is and carry a 15% restocking fee.</p>`;
    expect(titles()).toEqual([
      'The shop\'s notice: "Please note: clearance items are sold as-is and carry a 15% restocking fee."',
    ]);
  });

  it('leaves ordinary words alone', () => {
    document.body.innerHTML = `<nav><a href="/w">Warning: sale ends soon</a></nav>
      <p>It is important to us that you are happy with your order.</p>
      <p>We note every review. Note the two-year warranty on this lamp.</p>
      <footer><p>Important: prices include VAT.</p></footer>
      <button>Warning: delete basket</button>
      <p hidden>Caution: hidden text.</p>`;
    expect(titles()).toEqual([]);
  });

  it('counts one notice once, and at most four', () => {
    document.body.innerHTML = `<div><p><b>Warning:</b> <span>first notice here.</span></p></div>
      ${'<p>Caution: another notice on this page.</p>'.repeat(6)}`;
    expect(titles()).toHaveLength(4);
    expect(titles()[0]).toBe('The shop\'s notice: "Warning: first notice here."');
  });
});
