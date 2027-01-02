import { describe, expect, it } from 'vitest';
import { fitsWords, ruleLines, tryValue, typedValue, valueFits } from '@/domain/schemas/ruleLines';
import type { SchemaDefinition, SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';

const field = (definition: SchemaDefinition, required = false) =>
  ({
    kind: 'slot',
    name: 'code',
    path: 'nodes/trip/slots/code',
    semanticPath: 'trip/code',
    definition,
    required,
  }) as SchemaFieldRow;

const words = (row: SchemaFieldRow) => ruleLines(row).map((line) => line.words);
const attempt = (row: SchemaFieldRow, text: string) =>
  tryValue(row, typedValue(row.definition, text));

const code = field({
  type: 'string',
  minLength: 6,
  maxLength: 8,
  pattern: '^[A-Z]{2}-[0-9]+$',
  examples: ['KY-2027'],
  provenanceRequired: true,
});

describe('the rules of one field', () => {
  it('gives each rule its own line and its name', () => {
    expect(words(code)).toEqual([
      'Text',
      'Optional',
      'Minimum length: 6',
      'Maximum length: 8',
      'Pattern',
      'Source required',
    ]);
    expect(ruleLines(code)[4].exact).toBe('^[A-Z]{2}-[0-9]+$');
    expect(words(field({ type: 'string', minLength: 1 }, true))).toEqual([
      'Text',
      'Required',
      'Minimum length: 1',
    ]);
    expect(words(field({ type: 'array', items: { type: 'string', minLength: 1 } }))).toEqual([
      'List',
      'Optional',
      'Items: Text; Minimum length: 1',
    ]);
  });

  it('says which of several rules a value breaks', () => {
    expect(attempt(code, 'KY-2028')).toEqual({
      fits: true,
      warns: false,
      results: [true, true, true, true, true, undefined],
      reason: undefined,
    });
    expect(attempt(code, 'kyoto')).toMatchObject({
      fits: false,
      results: [true, true, false, true, false, undefined],
    });
    expect(attempt(code, 'kyoto-1')).toMatchObject({
      fits: false,
      results: [true, true, true, true, false, undefined],
    });
  });

  it('holds a limit that only warns against the value, and the value still fits', () => {
    const goal = field({ type: 'string', maxWords: 4, warn: { maxWords: 2 } });
    expect(ruleLines(goal).map(({ words, warn }) => [words, !!warn])).toEqual([
      ['Text', false],
      ['Optional', false],
      ['Maximum words: 4', false],
      ['Maximum words: 2', true],
    ]);
    expect(attempt(goal, 'see the sea')).toMatchObject({
      fits: true,
      warns: true,
      results: [true, true, true, false],
      reason: undefined,
    });
    expect(attempt(goal, 'see the sea every day')).toMatchObject({ fits: false, warns: false });
  });

  it('checks only the kind when the kind is wrong', () => {
    const budget = field({ type: 'integer', minimum: 0, maximum: 9000 }, true);
    expect(attempt(budget, 'a lot')).toMatchObject({
      fits: false,
      results: [false, undefined, undefined, undefined],
    });
    expect(attempt(budget, '12000')).toMatchObject({
      fits: false,
      results: [true, true, true, false],
    });
    expect(attempt(budget, '4200').fits).toBe(true);
    expect(attempt(budget, '42.5')).toMatchObject({
      fits: false,
      results: [false, undefined, undefined, undefined],
    });
  });

  it('gives the reason when no line speaks for it', () => {
    const place = field({
      type: 'object',
      properties: { city: { type: 'string' } },
      requiredProperties: ['city'],
    });
    const { fits, results, reason } = attempt(place, '{"country":"Japan"}');
    expect(fits).toBe(false);
    expect(results).not.toContain(false);
    expect(reason).toMatch(/city/);
  });

  it('does not judge a rule that is still being written', () => {
    expect(attempt(field({ type: 'string', pattern: '[' }), 'x').fits).toBeUndefined();
  });

  it('tells a value that passes apart from one that also needs a source', () => {
    expect(fitsWords(code)).toBe('Fits, with a source');
    expect(fitsWords(field({ type: 'string' }))).toBe('Fits');
    expect(valueFits(code, 'KY-2028')).toBe(true);
    expect(valueFits(code, 12)).toBe(false);
    expect(valueFits(code, undefined)).toBeUndefined();
  });
});

describe('what a person types', () => {
  it.each<[SchemaDefinition, string, unknown]>([
    [{ type: 'string' }, '42', '42'],
    [{ type: 'number' }, '4.50', 4.5],
    [{ type: 'number' }, '1e999', '1e999'],
    [{ type: 'boolean' }, 'false', false],
    [{ type: 'boolean' }, 'no', 'no'],
    [{ type: 'null' }, 'null', null],
    [{ type: 'array', items: { type: 'string' } }, 'peanuts, shellfish,', ['peanuts', 'shellfish']],
    [{ type: 'array', items: { type: 'integer' } }, '1, 2', [1, 2]],
    [{ type: 'array' }, '["a, b"]', ['a, b']],
    [{ type: 'object' }, '{"city":"Kyoto"}', { city: 'Kyoto' }],
    // Without a kind, only a listed value says that a number is meant.
    [{ enum: [1, 2] }, '2', 2],
    [{ enum: ['1', '2'] }, '2', '2'],
    [{}, '2', '2'],
  ])('reads %j from %s', (definition, text, value) => {
    expect(typedValue(definition, text)).toEqual(value);
  });
});
