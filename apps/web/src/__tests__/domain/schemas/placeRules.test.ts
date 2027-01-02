import { describe, expect, it } from 'vitest';
import { patternWords } from '@/domain/schemas/patternWords';
import { placeRules, relatedRules, rowTags, wholeRules } from '@/domain/schemas/placeRules';
import { schemaFieldRows } from '@/domain/schemas/schemaFieldEditing';

const definition = {
  nodes: {
    trip: {
      required: true,
      slots: {
        start: {
          type: 'string',
          minLength: 1,
          pattern: '^\\d{4}-\\d{2}-\\d{2}$',
          examples: ['2027-04-10'],
          description: 'First day',
        },
        code: { type: 'string', pattern: '^(a|b)+$', examples: ['ab'], maxLength: 9, maxWords: 1 },
        people: {
          type: 'array',
          itemKey: 'name',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', minLength: 1 },
              bags: {
                type: 'array',
                items: { type: 'object', properties: { kg: { type: 'number' } } },
              },
            },
            requiredProperties: ['name'],
          },
        },
      },
      requiredSlots: ['start'],
    },
    kind: { value: { type: 'string', const: 'Trip' } },
  },
  rules: [{ id: 'ask', description: 'Agree on trip/start first.' }],
};
const rows = schemaFieldRows(definition);
const row = (path: string) => rows.find((one) => one.semanticPath === path)!;
const said = (path: string, level: 'strict' | 'guided' | 'free' = 'guided') =>
  placeRules(row(path), level).map((rule) => `${rule.level}: ${rule.words}`);

const rowsOf = (path: string, rule: string) =>
  placeRules(row(path), 'guided')
    .find(({ key }) => key === rule)
    ?.rows?.map(({ label, parts }) =>
      [label, parts.map(({ text }) => text).join(' | ')].filter(Boolean).join(': ')
    );

describe('the rules of a place', () => {
  it('tells a rule that is checked from what a place means', () => {
    expect(said('trip/start')).toEqual([
      'error: Text',
      'error: Required',
      'error: Minimum length: 1',
      'error: Pattern: YYYY-MM-DD',
      'meaning: First day',
    ]);
    // A pattern without plain words keeps its example, and the card has the exact text.
    expect(said('trip/code')).toContain('meaning: Examples: ab');
    expect(rowsOf('trip/code', 'pattern')).toEqual(['^(a|b)+$']);
    expect(said('trip/code')).toContain('error: Optional');
  });

  it('only warns about every rule when an older section is free', () => {
    expect(said('trip/start', 'free').slice(0, 2)).toEqual(['warn: Text', 'warn: Required']);
  });

  it('says for a section whether more can be added', () => {
    expect(said('trip')).toContain('error: Other fields: Allowed');
    expect(said('trip', 'strict')).toContain('error: Other fields: Not allowed');
    expect(wholeRules(definition, rows).map(({ words }) => words)).toEqual([
      'Required: trip',
      'Other fields: Allowed',
    ]);
  });

  it('reads a section that is one value like a field', () => {
    expect(said('kind')).toEqual(['error: Text', 'error: Optional', 'error: Fixed value: Trip']);
  });

  it('names every part inside a list of groups', () => {
    expect(said('trip/people')).toEqual(
      expect.arrayContaining(['error: Items: Group', 'error: Unique by: name'])
    );
    expect(rowsOf('trip/people', 'items')).toEqual([
      'name: Text | Minimum length: 1 | Required',
      'bags: List',
      'bags › kg: Number',
    ]);
  });

  it('lists the shared rules that name the place', () => {
    expect(relatedRules(definition, rows, 'trip/start')).toMatchObject([
      { level: 'meaning', words: 'Agree on trip/start first.' },
    ]);
    expect(relatedRules(definition, rows, 'trip/code')).toEqual([]);
  });

  it('shows what only warns, and the conditions of a place', () => {
    const date = { type: 'string', format: 'date' };
    const trip = {
      nodes: {
        trip: {
          requiredSlots: ['start'],
          warn: { requiredSlots: ['goal'] },
          slots: {
            start: date,
            end: date,
            goal: { type: 'string', maxWords: 9, warn: { maxWords: 4 }, synonyms: ['aim'] },
          },
        },
      },
      rules: [
        { id: 'o', kind: 'condition', at: 'trip', check: 'on_or_after', fields: ['end', 'start'] },
        { id: 'n', kind: 'needed_when', at: 'trip', field: 'end', when: 'goal', level: 'warn' },
      ],
    };
    const own = schemaFieldRows(trip);
    const goal = own.find(({ name }) => name === 'goal')!;
    expect(rowTags(goal).tags).toEqual([
      { level: 'error', words: 'Text' },
      { level: 'error', words: 'Maximum words' },
      { level: 'warn', words: 'Expected' },
    ]);
    expect(rowTags(goal).hidden).toEqual(['Maximum words']);
    expect(placeRules(goal, 'guided').map(({ level, words }) => `${level}: ${words}`)).toEqual([
      'error: Text',
      'warn: Expected',
      'error: Maximum words: 9',
      'warn: Maximum words: 4',
      'meaning: Synonyms: aim',
    ]);
    expect(relatedRules(trip, own, 'trip/end')).toMatchObject([
      { level: 'error', words: 'Compare: end on or after start', key: 'compare' },
      { level: 'warn', words: 'Needed when: end, if goal is filled in', key: 'needed_when' },
    ]);
  });

  it('gives every rule its name and its values', () => {
    expect(
      placeRules(row('trip/start'), 'guided').map(({ key, name }) => [
        key,
        name,
        rowsOf('trip/start', key ?? ''),
      ])
    ).toEqual([
      ['type', 'Type', ['Text']],
      ['required', 'Required', []],
      ['minLength', 'Minimum length', ['1']],
      ['pattern', 'Pattern', ['YYYY-MM-DD']],
      [undefined, undefined, undefined],
    ]);
  });

  it('keeps a row short and counts the rest', () => {
    const words = (path: string) => rowTags(row(path)).tags.map((tag) => tag.words);
    expect(rowTags(row('trip/start'))).toMatchObject({
      hidden: [],
      about: 'First day',
    });
    expect(words('trip/start')).toEqual(['Text', 'Pattern', 'Required']);
    const { hidden } = rowTags(row('trip/code'));
    expect(words('trip/code')).toEqual(['Text', 'Maximum length', 'Maximum words']);
    expect(hidden).toEqual(['Pattern']);
  });
});

it.each([
  ['^\\d{4}-\\d{2}-\\d{2}$', 'YYYY-MM-DD'],
  ['^[0-9]{2}:[0-9]{2}$', 'HH:MM'],
  ['^[A-Z]{3}$', '3 capital letters'],
  ['^\\d$', '1 digit'],
  // Partly understood is not understood.
  ['^[A-Z]{2}-[0-9]+$', undefined],
  ['^[A-Z]{2,3}$', undefined],
  ['^\\d{4}-\\d{2}-\\d{2}', undefined],
  ['^(a|b)$', undefined],
  ['[A-Z]{3}', undefined],
  [undefined, undefined],
])('says the pattern %s as %s', (pattern, words) => {
  expect(patternWords(pattern)).toBe(words);
});
