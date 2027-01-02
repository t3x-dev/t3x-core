# @t3x-dev/yschema

Schema validation helpers for T3X structured state. YSchema is the alpha
validation candidate that checks schema-backed YAML data and can report
deterministic fixes as YOps-compatible operations.

## What

`@t3x-dev/yschema` validates structured YAML values against a small schema
contract used by T3X. It is designed to sit next to YOps: YSchema checks state,
and YOps remains the deterministic mutation path.

## Why

T3X needs schema-backed state to be reviewable before it becomes a commit.
YSchema gives callers a package-level validation surface for catching shape
issues and preparing deterministic repair operations without requiring an LLM
in the mutation path.

## Principles

1. **A schema has two parts.** Rules are checked by code. Meaning is never checked: it tells people
   and AI what a field is for.
2. **A rule says one thing.** "At most 20 characters" is one rule, "needed when booked" is another.
3. **Rules combine in one way: all of them hold.** Nobody writes the "and".
4. **"Or" stays inside one rule,** such as a list of choices, or `is: [booked, paid]`. Rules never
   form a tree of and/or.
5. **A rule is an error or a warning.** An error stops a commit, a warning only tells. One field can
   have both for the same limit.
6. **Anything unusual is an own function.** It is data, comes with examples, and may use `or`.
7. **A new word needs a real use** that an own function makes clumsy. The official JSON Schema word
   comes first. A word never changes its meaning, because old commits are read with it.

[`principles.test.ts`](__tests__/principles.test.ts) holds the package to them.

## Release status

`@t3x-dev/yschema@1.3.1` is part of the public T3X alpha release surface.
Package visibility is public on npm, and the version is aligned with the T3X
alpha release train.

## Install

```bash
npm install @t3x-dev/yschema
```

## Sample

```typescript
import { validateTree } from '@t3x-dev/yschema';

const result = validateTree({
  schema: {
    yschema: '0.1',
    name: 'release-plan',
    nodes: {
      plan: {
        required: true,
        requiredSlots: ['title'],
        slots: {
          title: { type: 'string' },
        },
      },
    },
  },
  tree: {
    plan: {
      title: 'Release plan',
    },
  },
});

if (!result.valid) {
  console.log(result.errors);
}
```

## Lists and objects

A field of type `array` or `object` is unchecked inside until the schema
describes its contents:

```yaml
yschema: "0.1"
name: kubernetes-pod
strict: true
nodes:
  spec:
    slots:
      containers:
        type: array
        itemKey: name # required and unique in the list
        items:
          type: object
          requiredProperties: [name, image]
          properties:
            name: { type: string }
            image: { type: string }
            imagePullPolicy: { enum: [Always, IfNotPresent, Never] }
```

An error names the exact item, such as `spec/containers/1/image`. Property names
may use any case. `default`, `provenanceRequired` and `yopsHint` apply to a whole
field, not to a value inside it.

## Fields that the schema does not name

A section takes other fields unless it says no. `mode: strict` refuses them, and covers everything
inside the section. Without it, other fields are accepted and listed in `result.warnings`:

```yaml
yschema: "0.1"
name: service
mode: strict # no other fields
nodes:
  service:
    slots:
      image: { type: string }
  notes:
    mode: guided # other fields can be added here
```

`strict: true` means the same as `mode: strict`. Warnings never affect `valid` or `ready`.

Schemas from before rules had a level can also say `mode: free`. Every rule in such a part only
warns. In a new schema, put `warn` on the rules that should only warn.

## Rules that warn, conditions and own functions

A section or a field can also hold rules that only warn. They are listed in `result.warnings`:

```yaml
nodes:
  trip:
    requiredSlots: [start]
    warn: { requiredSlots: [goal] } # expected, but a trip without a goal is accepted
    slots:
      start: { type: string, format: date }
      end: { type: string, format: date }
      goal: { type: string, maxWords: 20, warn: { maxWords: 8 }, synonyms: [aim] }
      status: { enum: [to_book, booked] }
      reference: { type: string }
rules:
  - { id: order, kind: condition, at: trip, check: on_or_after, fields: [end, start] }
  - { id: booked, kind: needed_when, at: trip, field: reference, when: status, is: [booked] }
```

`at` is the part that a rule stands in. Use `days/*` for every entry of `days`, and leave it out for
the top. A field that starts with a slash, such as `/hotels`, starts at the top of the document. Add
`level: warn` to a rule that only tells. `check` is a comparison, `points_to`, or an own function
from `functions` at the top of the schema. A broken condition has the code `RULE_BROKEN`. The words
are explained below, in [Rules and meaning](#rules-and-meaning).

`synonyms`, `mentioned` and `choices` tell people and AI what a part means. Nothing checks them.

## Names of the rules

Each rule has one name, and T3X shows that name with the value exactly as the schema has it, such as
`Allowed values: to_book, booked`.

| In the schema | Name |
| --- | --- |
| `enum` | Allowed values |
| `const` | Fixed value |
| `minimum`, `maximum` | Minimum, Maximum |
| `minLength`, `maxLength` | Minimum length, Maximum length. In a list: Minimum items, Maximum items |
| `maxWords` | Maximum words |
| `pattern` | Pattern |
| `itemKey` | Unique by |
| `requiredSlots` | Required |
| `provenanceRequired` | Source required |
| `mode: strict` | Other fields: Not allowed |
| a comparison, such as `on_or_after` | Compare |
| `needed_when` | Needed when |
| `points_to` | Points to |
| a check from `functions` | Own function |

`@t3x-dev/yschema/docs` has a guide to every rule: what it does, an example that fits, one that
breaks it, and what is good to know. The Schema page takes the names and examples from it,
and `scripts/write-rule-docs.mjs` writes the pages of docs.t3x.dev from it. A test runs every example.

## Changing a schema

A schema file is only data. `@t3x-dev/yschema/edit` has every function that changes it, so a page,
a tool and an AI all follow the same rules:

```ts
import { editSchema } from '@t3x-dev/yschema/edit';

const result = editSchema(schema, {
  action: 'add_value',
  at: 'bookings/status',
  rule: 'enum',
  value: 'cancelled',
});
if (result.ok) save(result.schema);
else show(result.reason);
```

The schema that comes in stays as it is. Several actions in a list happen all together or not at
all. The result is a complete schema, or the reason why there is none. With `{ draft: true }` a part
may still be missing, for an editor where somebody is in the middle of writing.

| What changes | Actions |
| --- | --- |
| A section (`node`) or field (`slot`) | `add_part`, `rename_part`, `move_part`, `remove_part`, `set_type`, `set_detail`, `set_other_fields`, `change_part` for several changes at once |
| A rule on one field or section | `set_rule`, `remove_rule`, `set_level`, `add_value`, `remove_value` |
| A rule between fields, by its `id` | `add_between`, `set_between`, `remove_between`, `set_level`, `set_check`, `set_section`, `set_field`, `set_values`, `add_value`, `remove_value` |
| Own functions, relations and the whole schema | `set_function`, `remove_function`, `set_relation`, `rename_relation`, `remove_relation`, `set_mode` |

Rules and relations follow a part that gets a new name or a new place. A part that a rule or relation
still reads cannot be removed. `rulesFor` lists the rules that fit a type, `schemaParts` lists every
section and field, `copyPart` copies one from another schema, and `editPart` and `editRule` change a
field or rule that has no schema around it yet.
`SCHEMA_ACTION_GUIDE` has the same list in words for an AI.

## Single values

A node can be one value instead of a group of slots. This checks fields at the
top of a file:

```yaml
nodes:
  apiVersion: { required: true, value: { const: apps/v1 } }
  kind: { required: true, value: { const: Deployment } }
```

## Names

Node and slot names start with a letter and may use letters, numbers, `_` and
`-`, so `apiVersion` works as written. Items of a repeated node may also use dots
and start with a number, such as `my-app`, `api.v2` or `2048-game`. Case matters.
Relation types use lowercase letters, numbers and `_`.

Other names, such as the label `app.kubernetes.io/name`, can appear inside an
`object` slot or a `free` node.

## Rules and meaning

The new form of a schema has two layers. Rules are checked by code. Meaning is never checked: it
tells people and AI what a field is for.

```typescript
import { checkRules, readRuleSchema } from '@t3x-dev/yschema';

const trip = readRuleSchema({
  type: 'object',
  required: ['start', 'end'],
  properties: {
    start: {
      type: 'string',
      format: 'date',
      semantic: { description: 'The first day', ask: 'When would you like to leave?' },
    },
    end: { type: 'string', format: 'date' },
    goal: { type: 'string', warn: { maxWords: 12 } },
    status: { enum: ['to_book', 'booked'] },
    reference: { type: 'string' },
  },
  if: { properties: { status: { const: 'booked' } }, required: ['status'] },
  then: { required: ['reference'] },
  rules: [{ on_or_after: ['end', 'start'] }],
});

checkRules(trip, { start: '2027-04-10', end: '2027-04-01' }).errors[0].message;
// end must be on or after start (2027-04-10).
```

The form is official JSON Schema (2020-12) wherever it has a word, and the official tests of those
words run with the tests of this package. T3X adds these words, and other tools skip them:

| Word | What it says |
| --- | --- |
| `warn` | The rules in it only tell about a value. They never make `fits` false. |
| `rules` | Conditions between fields: `on_or_after`, `after`, `on_or_before`, `before`, `at_least`, `more_than`, `at_most`, `less_than`, `same_as`, `points_to`, or an own function. |
| `itemKey` | The field that names an item. Every item has it, and no two are the same. |
| `maxWords` | The most words in a text. |
| `functions` | Own rules, by name. |
| `semantic` | `description`, `synonyms`, `instructions`, `examples`, `ask`, `mentioned`, `choices`. |

A place such as `hotel/price` starts at the part that has the rule. A place that starts with a
slash, such as `/people`, starts at the top of the document. `points_to` takes the field, the list,
and the field to look in. Without the last one it looks at the names of a group.

`readRuleSchema` refuses a schema that says something T3X would not check: an unknown word, a limit
without an effect, or a condition about a field that does not exist. Names that start with `x-` are
free to use. An official schema with words that T3X leaves out, such as `oneOf` or `$ref`, is refused
too, so nobody thinks that they are checked.

### Own functions

A function is data, in the style of [JSON Logic](https://jsonlogic.com). It cannot repeat itself,
reach the network or change a value.

```json
{
  "long_trip_rest": {
    "says": "A trip of more than 14 days needs a rest day.",
    "takes": ["from", "to", "rest"],
    "check": {
      "or": [
        { "<=": [{ "days_between": [{ "var": "from" }, { "var": "to" }] }, 14] },
        { "!!": { "var": "rest" } }
      ]
    },
    "examples": {
      "fits": [["2027-04-10", "2027-04-12", null]],
      "breaks": [["2027-04-01", "2027-04-30", null]]
    }
  }
}
```

Use it as a rule: `{ "long_trip_rest": ["start", "end", "rest_day"] }`. The operations are `var`,
`==`, `!=`, `<`, `<=`, `>`, `>=`, `and`, `or`, `!`, `!!`, `in`, `+`, `-`, `*`, `/`, `sum`, `count`
and `days_between`. When a value is missing, a comparison has no answer and the rule holds, as a
`CHECK` in a database does. `readRuleSchema` runs the examples and refuses a function that gives
another answer.

### Schemas of the old form

`translateYSchema` reads a schema with `yschema: "0.1"` as the new form. Strict parts become errors,
free parts become warnings, and it lists what has no form any more.
