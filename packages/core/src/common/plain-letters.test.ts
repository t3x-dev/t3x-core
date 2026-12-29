import { expect, it } from 'vitest';
import { toPlainLetters } from './plain-letters';

it('takes accents off Latin letters and leaves other scripts as they are', () => {
  expect(toPlainLetters('Café Łódź Ærø')).toBe('Cafe Lodz AEro');
  expect(toPlainLetters('が 한국어 कीमत')).toBe('が 한국어 कीमत');
});
