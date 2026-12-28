import { describe, expect, it } from 'vitest';
import { containsQuote, pagesWithQuote, quoteContext } from '../lib/source-quote';

describe('quoted words', () => {
  it.each([
    ['a line break', 'Refunds are paid\nwithin 14 days.', 'Refunds are paid within 14 days.'],
    ['a word split at a line end', 'a reim-\nbursement claim', 'a reimbursement claim'],
    ['curly quotation marks', 'the “final” price isn’t', 'the "final" price isn\'t'],
    ['letters set apart', 'T o t a l due', 'Total due'],
    ['a ligature', 'an e\uFB03cient plan', 'an efficient plan'],
    ['text without spaces between words', '退款将在14天内支付', '14天内'],
  ])('ignores %s', (_, text, quote) => expect(containsQuote(text, quote)).toBe(true));

  it.each([
    ['another number', 'within 14 days', 'within 41 days'],
    ['part of a number', 'within 15 days', '5 days'],
    ['part of a decimal', 'about 1.5 days', '5 days'],
    ['the end of a range', 'in 3-5 days', '5 days'],
    ['the start of a longer number', 'pay 10', 'pay 1'],
    ['the start of a decimal', 'pay 10.50 now', 'pay 10'],
    ['two numbers read as one', 'rows 10 20', '1020'],
    ['part of a word', 'the partner pays', 'the part'],
    ['a different case', 'You may not', 'you MAY not'],
    ['a dropped word', 'You may not cancel', 'You may cancel'],
    ['nothing', 'text', ' '],
  ])('refuses %s', (_, text, quote) => expect(containsQuote(text, quote)).toBe(false));

  it('names every page, and the first page of a quote that runs on', () => {
    const pages = ['Terms. The buyer', 'pays in May. Terms.', 'End'];
    expect(pagesWithQuote(pages, 'Terms.')).toEqual([1, 2]);
    expect(pagesWithQuote(pages, 'The buyer pays in May.')).toEqual([1]);
    expect(pagesWithQuote(pages, 'pays in May.')).toEqual([2]);
  });

  it('copies the original text around the words, cut between words', () => {
    const page = `Clause 9. “Fees”\nstay the same. Cancel within\n45 days of the invoice. No fee ap-\nplies.`;
    expect(quoteContext(page, 'Cancel within 45 days of the invoice.')).toEqual({
      before: 'Clause 9. “Fees” stay the same.',
      after: 'No fee ap- plies.',
    });
    expect(quoteContext('Only this.', 'Only this.')).toEqual({});
    expect(quoteContext(page, 'Cancel within 54 days')).toBeNull();
    expect(quoteContext('an e\uFB03cient cafe\u0301 plan', 'caf\u00e9')).toEqual({
      before: 'an e\uFB03cient',
      after: 'plan',
    });

    const long = quoteContext(`${'before '.repeat(90)}QUOTE${' after'.repeat(90)}`, 'QUOTE');
    expect(long?.before).toMatch(/^…(before )+before$/);
    expect(long?.after).toMatch(/^(after )+after…$/);
    expect(long!.before!.length + long!.after!.length).toBeLessThanOrEqual(322);
  });
});
