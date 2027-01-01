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

describe('the rules of a place', () => {
  it('calls a checked rule strict and an explanation guided', () => {
    expect(said('trip/start')).toEqual([
      'strict: Text',
      'strict: Required',
      'strict: Not empty',
      'strict: Written as YYYY-MM-DD',
      'guided: First day',
    ]);
    // A pattern without plain words keeps its exact text and its example.
    expect(said('trip/code')).toContain('guided: Example: ab');
    expect(placeRules(row('trip/code'), 'guided').find(({ exact }) => exact)?.exact).toBe(
      '^(a|b)+$'
    );
    expect(said('trip/code')).toContain('free: Can be left out');
  });

  it('says what stops nothing when the section is free', () => {
    expect(said('trip/start', 'free').slice(0, 2)).toEqual(['free: Text', 'free: Required']);
  });

  it('says for a section whether more can be added', () => {
    expect(said('trip')).toContain('free: Other fields can be added');
    expect(said('trip', 'strict')).toContain('strict: No other fields');
    expect(wholeRules(definition, rows).map(({ words }) => words)).toEqual([
      'Needs trip',
      'Other sections and fields can be added',
    ]);
  });

  it('reads a section that is one value like a field', () => {
    expect(said('kind')).toEqual(['strict: Text', 'free: Can be left out', 'strict: Always Trip']);
  });

  it('names every part inside a list of groups', () => {
    expect(said('trip/people')).toEqual(
      expect.arrayContaining([
        'strict: Each item: Group',
        'strict: Each name only once',
        'strict: name: Text, Required',
        'strict: bags › kg: Number',
      ])
    );
  });

  it('lists the shared rules that name the place', () => {
    expect(relatedRules(definition, rows, 'trip/start')).toEqual([
      { level: 'guided', words: 'Agree on trip/start first.' },
    ]);
    expect(relatedRules(definition, rows, 'trip/code')).toEqual([]);
  });

  it('keeps a row short and counts the rest', () => {
    expect(rowTags(row('trip/start'))).toEqual({
      tags: ['Text', 'YYYY-MM-DD', 'Required'],
      hidden: [],
      about: 'First day',
    });
    const { tags, hidden } = rowTags(row('trip/code'));
    expect(tags).toEqual(['Text', 'Set format', 'Up to 9 characters']);
    expect(hidden).toEqual(['Up to 1 word']);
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
