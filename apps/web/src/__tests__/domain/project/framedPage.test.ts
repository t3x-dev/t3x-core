import { expect, it } from 'vitest';
import { framedPage } from '@/domain/project/framedPage';

it('keeps a link to a part of the page inside the page, and leaves everything else', () => {
  const rest = '<a href="https://example.com/#top">x</a> &lt;a href=&quot;#s1&quot;';
  expect(framedPage(`<a href="#s1">Team</a>${rest}`)).toBe(
    `<a href="about:srcdoc#s1">Team</a>${rest}`
  );
});
