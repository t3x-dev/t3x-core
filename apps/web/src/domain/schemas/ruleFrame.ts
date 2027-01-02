import { type RuleDoc, ruleDocs } from '@t3x-dev/yschema/docs';
import { isCondition } from '@t3x-dev/yschema/edit';
import { conditionWords } from './conditionRules';
import { fieldFormat, fieldTypeLabel } from './fieldTypes';
import { ruleWords } from './fieldWords';
import { patternWords } from './patternWords';
import { limitNames, said, settingName } from './ruleNames';
import { type SchemaDefinition, schemaRecord } from './schemaFieldEditing';

/** One line of a rule: a value stands in a slot, and a word joins two slots. */
export interface RuleRow {
  label?: string;
  parts: RulePart[];
}
export interface RulePart {
  text: string;
  joins?: boolean;
}

const slots = (...values: unknown[]): RulePart[] => values.map((value) => ({ text: said(value) }));
const joins = (text: string): RulePart => ({ text, joins: true });
const list = (value: unknown): unknown[] => (value === undefined ? [] : [value].flat());
/** A place without the `*` of an entry. */
const place = (value: unknown) => String(value ?? '').replace(/^\/|\/\*(?=\/|$)/g, '');

/** The name of a rule. In a list, a length counts the items. */
export const ruleName = (key: string, definition?: SchemaDefinition) =>
  key in limitNames ? settingName(key, definition) : ruleDocs[key].name;

const others = { strict: 'Not allowed', guided: 'Allowed', free: 'Warning' } as const;

/** What stands inside a group or inside each item of a list, one line for each part. */
function partRows(definition: SchemaDefinition, around = ''): RuleRow[] {
  const inside = schemaRecord(definition.items ?? definition);
  const needed = list(inside.requiredProperties);
  return Object.entries(schemaRecord(inside.properties)).flatMap(([name, value]) => {
    const part = schemaRecord(value);
    return [
      {
        label: `${around}${name}`,
        parts: slots(
          fieldTypeLabel(part),
          ...ruleWords({ definition: part }),
          ...(needed.includes(name) ? [ruleName('required')] : [])
        ),
      },
      ...partRows(part, `${around}${name} › `),
    ];
  });
}

/** The values of a rule between places, with the words that join them. */
function betweenRow(rule: SchemaDefinition): RulePart[] {
  const names = list(rule.fields).map(place);
  if (rule.kind === 'needed_when')
    return [
      ...slots(place(rule.field)),
      joins('when'),
      ...slots(place(rule.when)),
      ...(list(rule.is).length ? [joins('is'), ...slots(...list(rule.is))] : []),
    ];
  if (!isCondition(rule))
    return [
      ...slots(place(rule.from)),
      joins(String(rule.relationType ?? '')),
      ...slots(place(rule.to)),
    ];
  const check = String(rule.check ?? '');
  // The third name is a part of each item.
  if (check === 'points_to') return [...slots(names[0]), joins('in'), ...slots(names[1])];
  return Object.hasOwn(conditionWords, check)
    ? [
        ...slots(names[0]),
        joins(conditionWords[check].replace('must be ', '')),
        ...slots(...names.slice(1)),
      ]
    : slots(...names);
}

/** Everything that a rule holds. `held` is the part of the schema where it is written. */
export function ruleRows(key: string, held: SchemaDefinition): RuleRow[] {
  const row = (...values: unknown[]) => [{ parts: slots(...values) }];
  if (ruleDocs[key].group === 'between') {
    const parts = betweenRow(held);
    return key === 'own_function' ? [...row(held.check), { parts }] : [{ parts }];
  }
  if (key === 'type') return [...row(fieldTypeLabel(held)), ...(held.items ? [] : partRows(held))];
  if (key === 'items') {
    const rows = partRows(held);
    const item = schemaRecord(held.items);
    return rows.length ? rows : row(fieldTypeLabel(item), ...ruleWords({ definition: item }));
  }
  if (key === 'mode') return row(others[held.mode as keyof typeof others] ?? others.guided);
  if (key === 'pattern') return row(patternWords(held.pattern) ?? held.pattern);
  if (key === 'enum') return row(...list(held.enum));
  return key in limitNames || key === 'itemKey' ? row(held[key]) : [];
}

export interface RuleExample {
  rows: RuleRow[];
  fits: RuleRow[];
  breaks: RuleRow[];
}

/** A value and one that does not fit, for the types without a format. */
const typeExamples: Record<string, [unknown, unknown]> = {
  number: [4.5, 'four'],
  integer: [4, 4.5],
  boolean: [true, 'maybe'],
};

/** A value of the rule itself and one that breaks it, for the rules that name their values. */
function ownExample(key: string, held: SchemaDefinition): [unknown, unknown] | undefined {
  if (key === 'type') {
    const format = fieldFormat(held);
    return format ? [format.example, 'Kyoto trip'] : typeExamples[String(held.type)];
  }
  const value = held[key];
  if (typeof value === 'number' && key === 'minimum') return [value, value - 1];
  if (typeof value === 'number' && key === 'maximum') return [value, value + 1];
  if (value === undefined || (key !== 'enum' && key !== 'const')) return;
  const values = key === 'enum' ? list(value) : [value];
  const other = values.every((item) => typeof item === 'number')
    ? Math.max(...(values as number[])) + 1
    : ['paid', 'other', 'another'].find((item) => !values.includes(item));
  return [values[0], other];
}

const brief = (value: unknown): string =>
  value && typeof value === 'object'
    ? Object.entries(value)
        .map(([key, item]) => (item && typeof item === 'object' ? key : `${key}: ${said(item)}`))
        .join(', ')
    : said(value);

/** The values of an example, without the section around them. A field that is left out has an
 * empty slot. */
function valueRows({ group, example }: RuleDoc, tree: unknown): RuleRow[] {
  const sections = Object.entries(schemaRecord(tree));
  const [[name, only]] = sections;
  if (sections.length > 1)
    return sections.map(([label, value]) => ({ label, parts: slots(brief(value)) }));
  const values = schemaRecord(only);
  const fields = Object.keys(schemaRecord(schemaRecord(example.schema.nodes[name]).slots));
  const repeated = schemaRecord(example.schema.nodes[name]).repeated === true;
  const names = repeated ? Object.keys(values) : [...new Set([...fields, ...Object.keys(values)])];
  return names.map((label) => ({
    label: group === 'value' && names.length === 1 ? undefined : label,
    parts: slots(
      ...(Array.isArray(values[label]) ? list(values[label]) : [values[label] ?? '']).map(brief)
    ),
  }));
}

/** A small example of a rule: its values, one that fits and one that does not. Nothing when the
 * values alone cannot show it. */
export function ruleExample(key: string, held: SchemaDefinition = {}): RuleExample | undefined {
  const own = ownExample(key, held);
  if (own)
    return { rows: [], fits: [{ parts: slots(own[0]) }], breaks: [{ parts: slots(own[1]) }] };
  if (key === 'type') return;
  const doc = ruleDocs[key];
  const { schema, fits, breaks } = doc.example;
  // An own function has its own meaning, and a source or a relation is not in the value.
  if (['own_function', 'provenanceRequired', 'required_relation'].includes(key)) return;
  const [node] = Object.values(schema.nodes);
  const [field] = Object.values(schemaRecord(schemaRecord(node).slots));
  const written = doc.group === 'between' ? schema.rules?.[0] : field;
  const rows = ruleRows(key, key === 'mode' ? { mode: schema.mode } : schemaRecord(written));
  return {
    // Its value is another one than the rule above has, so it stands beside the name.
    rows: key in limitNames ? rows.map((row) => ({ ...row, label: doc.name })) : rows,
    fits: valueRows(doc, fits[0]),
    breaks: valueRows(doc, breaks[0]),
  };
}
