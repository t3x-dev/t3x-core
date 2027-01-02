import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkRules, type RuleSchema, readRuleSchema } from '../src/index';

/** The official tests of JSON Schema. https://github.com/json-schema-org/JSON-Schema-Test-Suite */
const FOLDER = new URL('../__fixtures__/json-schema/', import.meta.url);

interface Group {
  description: string;
  schema: unknown;
  compatibility?: string;
  tests: { description: string; data: unknown; valid: boolean; compatibility?: string }[];
}

/** Whether a test is about the version of JSON Schema that T3X uses. */
const isFor2020 = (compatibility?: string) =>
  (compatibility?.split(',') ?? []).every((one) => {
    const version = Number(one.replace(/\D/g, ''));
    if (one.startsWith('<')) return version >= 2020;
    return one.startsWith('=') ? version === 2020 : version <= 2020;
  });

/**
 * JSON Schema lets a checker skip `format`, and T3X always checks it. And T3X does not look up
 * which letters a name such as xn--11b2er09f stands for, because that needs a large table.
 */
const isSkipped = (description: string) =>
  description.endsWith('is only an annotation by default') || LETTERS.test(description);
const LETTERS =
  /Punycode|tone mark|Combining|Nonspacing|Enclosing|DISALLOWED|MIDDLE DOT|KERAIA|GERESH|GERSHAYIM|Arabic-Indic|ZERO WIDTH|3rd and 4th/;

const WORDS = new Set(
  (
    '$schema $comment title description default type enum const minimum maximum exclusiveMinimum ' +
    'exclusiveMaximum minLength maxLength pattern format minItems maxItems uniqueItems ' +
    'minProperties maxProperties propertyNames items required properties additionalProperties if ' +
    'then else allOf'
  ).split(' ')
);
const PARTS = ['items', 'additionalProperties', 'propertyNames', 'if', 'then', 'else'];
/** Whether the schema only uses words that T3X knows. T3X refuses the others when it reads them. */
function isOurs(schema: unknown): boolean {
  if (typeof schema === 'boolean') return true;
  return Object.entries(schema as object).every(([word, value]) => {
    if (!WORDS.has(word)) return false;
    if (word === 'properties' || word === 'allOf') return Object.values(value).every(isOurs);
    return PARTS.includes(word) ? isOurs(value) : true;
  });
}

const files = readdirSync(FOLDER).filter((name) => name.endsWith('.json'));
const groups = files.flatMap((file) => {
  const { tests } = JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8')) as { tests: Group[] };
  return tests
    .filter(({ compatibility }) => isFor2020(compatibility))
    .map((group) => ({
      ...group,
      file,
      tests: group.tests.filter(
        ({ compatibility, description }) => isFor2020(compatibility) && !isSkipped(description)
      ),
    }));
});
const ours = groups.filter(({ schema }) => isOurs(schema));

describe('the official tests of JSON Schema', () => {
  it('covers a known number of tests, so none can disappear', () => {
    const count = (list: typeof groups) => list.reduce((sum, { tests }) => sum + tests.length, 0);
    expect({ ours: count(ours), others: count(groups) - count(ours) }).toMatchInlineSnapshot(`
      {
        "others": 90,
        "ours": 910,
      }
    `);
  });

  for (const { file, description, schema, tests } of ours) {
    it(`${file.replace('.json', '')}: ${description}`, () => {
      const wrong = tests.filter(
        ({ data, valid }) => checkRules(schema as RuleSchema, data).fits !== valid
      );
      expect(wrong).toEqual([]);
    });
  }

  it('refuses a schema with a word that it does not check', () => {
    const others = groups.filter(
      ({ schema }) => !isOurs(schema) && typeof schema === 'object' && schema !== null
    );
    expect(others.length).toBeGreaterThan(0);
    for (const { schema } of others) expect(() => readRuleSchema(schema)).toThrow();
  });
});
