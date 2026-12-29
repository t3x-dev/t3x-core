/** Letters that Unicode does not split into a base letter and an accent. */
const PLAIN_LETTERS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  Æ: 'AE',
  œ: 'oe',
  Œ: 'OE',
  ø: 'o',
  Ø: 'O',
  đ: 'd',
  Đ: 'D',
  ð: 'd',
  Ð: 'D',
  ł: 'l',
  Ł: 'L',
  þ: 'th',
  Þ: 'Th',
  ı: 'i',
};

/** Writes accented Latin letters without accents, so "Café" becomes "Cafe". Other scripts stay. */
export function toPlainLetters(text: string): string {
  return text
    .normalize('NFC')
    .replace(
      /\p{Script=Latin}/gu,
      (letter) => PLAIN_LETTERS[letter] ?? letter.normalize('NFKD').replace(/\p{M}+/gu, '')
    );
}
