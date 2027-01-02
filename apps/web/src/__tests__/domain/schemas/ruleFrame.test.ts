import { SCHEMA_FORMATS } from '@t3x-dev/yschema';
import { ruleDocs } from '@t3x-dev/yschema/docs';
import { expect, it } from 'vitest';
import { testSchemaFieldValue } from '@/domain/schemas/fieldValidation';
import { type RuleRow, ruleExample, ruleRows } from '@/domain/schemas/ruleFrame';

const said = (rows: RuleRow[] = []) =>
  rows.map(({ label, parts }) =>
    [label && `${label}:`, ...parts.map(({ text, joins }) => (joins ? text : `[${text}]`))]
      .filter(Boolean)
      .join(' ')
  );

it('puts each value of a rule in its own slot', () => {
  expect(said(ruleRows('enum', { enum: ['to_book', 'booked', 3] }))).toEqual([
    '[to_book] [booked] [3]',
  ]);
  expect(said(ruleRows('const', { const: false }))).toEqual(['[false]']);
  expect(said(ruleRows('mode', { mode: 'strict' }))).toEqual(['[Not allowed]']);
  expect(
    said(
      ruleRows('needed_when', { kind: 'needed_when', field: 'end', when: 'status', is: ['a', 'b'] })
    )
  ).toEqual(['[end] when [status] is [a] [b]']);
  const check = (name: string, fields: string[]) => ({ kind: 'condition', check: name, fields });
  expect(said(ruleRows('compare', check('on_or_after', ['end', '/trip/start'])))).toEqual([
    '[end] on or after [trip/start]',
  ]);
  expect(said(ruleRows('points_to', check('points_to', ['hotel', '/hotels', 'name'])))).toEqual([
    '[hotel] in [hotels]',
  ]);
  expect(said(ruleRows('own_function', check('rest', ['start', 'end'])))).toEqual([
    '[rest]',
    '[start] [end]',
  ]);
  expect(
    said(
      ruleRows('required_relation', {
        kind: 'required_relation',
        from: 'a',
        to: 'b/*',
        relationType: 'solves',
      })
    )
  ).toEqual(['[a] solves [b]']);
});

it('has a small example for every rule whose values can show it', () => {
  const without = Object.keys(ruleDocs).filter((key) => !ruleExample(key, { type: 'number' }));
  expect(without).toEqual(['provenanceRequired', 'own_function', 'required_relation']);
  const example = (key: string) => {
    const { rows, fits, breaks } = ruleExample(key)!;
    return [said(rows), said(fits), said(breaks)];
  };
  // A rule that names its values shows its own.
  const own = (key: string, value: unknown) => {
    const { rows, fits, breaks } = ruleExample(key, { [key]: value })!;
    return [rows, fits, breaks].flatMap(said);
  };
  expect(own('enum', ['paid', 'free'])).toEqual(['[paid]', '[other]']);
  expect(own('enum', [1, 5])).toEqual(['[1]', '[6]']);
  expect(own('minimum', 0)).toEqual(['[0]', '[-1]']);
  expect(own('maximum', 8)).toEqual(['[8]', '[9]']);
  expect(example('enum')).toEqual([
    ['Allowed values: [to_book] [booked]'],
    ['[booked]'],
    ['[paid]'],
  ]);
  // A field that is left out has an empty slot.
  expect(example('required')).toEqual([[], ['start: [2027-04-10]'], ['start: []']]);
  expect(example('needed_when')[2]).toEqual(['status: [booked]', 'reference: []']);
});

it('shows a value for each format that fits, and one that does not', () => {
  for (const [format, { example }] of Object.entries(SCHEMA_FORMATS)) {
    const held = { type: 'string', format };
    const [fits, breaks] = ['fits', 'breaks'].map(
      (side) => ruleExample('type', held)![side as 'fits'][0].parts[0].text
    );
    expect(fits).toBe(example);
    expect(testSchemaFieldValue(held, false, 'value', fits).passed).toBe(true);
    expect([format, testSchemaFieldValue(held, false, 'value', breaks).passed]).toEqual([
      format,
      false,
    ]);
  }
});
