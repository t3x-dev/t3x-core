import type { YValue } from '@t3x-dev/yops';
import { dump } from 'js-yaml';

/**
 * The guide to every rule: one entry for each, in the words that people read. The Schema page
 * opens it from a rule, and the documentation pages are written from it
 * (`scripts/write-rule-docs.mjs`). `rule-docs.test.ts` runs every example through the engine.
 */
export interface RuleDoc {
  /** The address of its page, such as `allowed-values`. */
  slug: string;
  name: string;
  /** How a schema writes it, such as `enum`. */
  word: string;
  group: 'value' | 'place' | 'between';
  /** What can have this rule. */
  for: string;
  says: string;
  example: {
    /** The parts of a schema that the example needs. */
    schema: {
      nodes: Record<string, YValue>;
      rules?: YValue[];
      functions?: Record<string, YValue>;
      relationTypes?: Record<string, YValue>;
      mode?: 'strict';
    };
    fits: YValue[];
    breaks: YValue[];
    /** What is said about the first value that breaks the rule. */
    because: string;
  };
  details: string[];
}

export const ruleDocGroups: { group: RuleDoc['group']; name: string }[] = [
  { group: 'value', name: 'On a value' },
  { group: 'place', name: 'On a field or section' },
  { group: 'between', name: 'Between fields' },
];

const trip = (slots: Record<string, YValue>) => ({ nodes: { trip: { slots } } });
const both = 'It stops a commit, or only warns when it stands under `warn`.';
const empty =
  'A field that is left out does not break it. Add Required when the value must be there.';

export const ruleDocs: Readonly<Record<string, RuleDoc>> = {
  type: {
    slug: 'type',
    name: 'Type',
    word: 'type',
    group: 'value',
    for: 'Every field',
    says: 'What kind of value the field holds, such as text, a number or a date.',
    example: {
      schema: trip({ start: { type: 'string', format: 'date' } }),
      fits: [{ trip: { start: '2027-04-10' } }],
      breaks: [{ trip: { start: 'next April' } }, { trip: { start: '2027-02-30' } }],
      because: 'The text is not a date.',
    },
    details: [
      'A date, an email or an amount of money is text with a checked `format`.',
      'A date has to exist. 30 February does not fit.',
      'A field without a type takes any value.',
      'A format that T3X does not know is a note for people and AI. Nothing checks it.',
    ],
  },
  enum: {
    slug: 'allowed-values',
    name: 'Allowed values',
    word: 'enum',
    group: 'value',
    for: 'Text and numbers',
    says: 'The value has to be one of the values in this list.',
    example: {
      schema: trip({ status: { enum: ['to_book', 'booked'] } }),
      fits: [{ trip: { status: 'booked' } }],
      breaks: [{ trip: { status: 'paid' } }, { trip: { status: 'Booked' } }],
      because: 'The value is not in the list.',
    },
    details: [
      'Capital letters count: `Booked` is not `booked`.',
      'The list has at least one value.',
      '`choices` can explain what each value means. Nothing checks that text.',
      both,
      empty,
    ],
  },
  const: {
    slug: 'fixed-value',
    name: 'Fixed value',
    word: 'const',
    group: 'value',
    for: 'Every field',
    says: 'The value has to be exactly this one.',
    example: {
      schema: trip({ currency: { const: 'AUD' } }),
      fits: [{ trip: { currency: 'AUD' } }],
      breaks: [{ trip: { currency: 'JPY' } }],
      because: 'Only AUD fits.',
    },
    details: [
      'Use it for a value that never changes, such as a version or a kind.',
      'It does not fill in the value. Somebody still writes it.',
      both,
      empty,
    ],
  },
  minimum: {
    slug: 'minimum',
    name: 'Minimum',
    word: 'minimum',
    group: 'value',
    for: 'Numbers',
    says: 'The number has to be this or more.',
    example: {
      schema: trip({ people: { type: 'integer', minimum: 1 } }),
      fits: [{ trip: { people: 1 } }, { trip: { people: 4 } }],
      breaks: [{ trip: { people: 0 } }],
      because: 'The number is below 1.',
    },
    details: ['The minimum itself fits.', 'Use it with Maximum for a range.', both, empty],
  },
  maximum: {
    slug: 'maximum',
    name: 'Maximum',
    word: 'maximum',
    group: 'value',
    for: 'Numbers',
    says: 'The number has to be this or less.',
    example: {
      schema: trip({ people: { type: 'integer', maximum: 8 } }),
      fits: [{ trip: { people: 8 } }],
      breaks: [{ trip: { people: 9 } }],
      because: 'The number is above 8.',
    },
    details: ['The maximum itself fits.', 'Use it with Minimum for a range.', both, empty],
  },
  minLength: {
    slug: 'minimum-length',
    name: 'Minimum length',
    word: 'minLength',
    group: 'value',
    for: 'Text and lists',
    says: 'A text needs at least this many characters. A list needs at least this many items.',
    example: {
      schema: trip({ goal: { type: 'string', minLength: 10 } }),
      fits: [{ trip: { goal: 'See Kyoto in spring' } }],
      breaks: [{ trip: { goal: 'Rest' } }],
      because: 'The text is shorter than 10 characters.',
    },
    details: [
      'In a list the name is Minimum items, and it counts the items.',
      'Spaces count as characters.',
      'A minimum of 1 says that the text cannot be empty.',
      both,
      empty,
    ],
  },
  maxLength: {
    slug: 'maximum-length',
    name: 'Maximum length',
    word: 'maxLength',
    group: 'value',
    for: 'Text and lists',
    says: 'A text has at most this many characters. A list has at most this many items.',
    example: {
      schema: trip({ title: { type: 'string', maxLength: 12 } }),
      fits: [{ trip: { title: 'Kyoto 2027' } }],
      breaks: [{ trip: { title: 'Two weeks in Japan' } }],
      because: 'The text is longer than 12 characters.',
    },
    details: [
      'In a list the name is Maximum items, and it counts the items.',
      'Spaces count as characters.',
      both,
      empty,
    ],
  },
  maxWords: {
    slug: 'maximum-words',
    name: 'Maximum words',
    word: 'maxWords',
    group: 'value',
    for: 'Text',
    says: 'The text has at most this many words.',
    example: {
      schema: trip({ goal: { type: 'string', maxWords: 4 } }),
      fits: [{ trip: { goal: 'See Kyoto in spring' } }],
      breaks: [{ trip: { goal: 'See Kyoto and Nara in spring' } }],
      because: 'The text has 6 words.',
    },
    details: [
      'Words are separated by spaces. Chinese and Japanese text has no spaces, so use Maximum length there.',
      'This word is from T3X. Other JSON Schema tools skip it.',
      both,
      empty,
    ],
  },
  pattern: {
    slug: 'pattern',
    name: 'Pattern',
    word: 'pattern',
    group: 'value',
    for: 'Text',
    says: 'The text has to match this shape.',
    example: {
      schema: trip({ code: { type: 'string', pattern: '^[A-Z]{3}$' } }),
      fits: [{ trip: { code: 'KIX' } }],
      breaks: [{ trip: { code: 'Osaka' } }, { trip: { code: 'kix' } }],
      because: 'The text is not three capital letters.',
    },
    details: [
      'It is written as a regular expression. T3X says simple ones in words, such as 3 capital letters.',
      'Start with `^` and end with `$` to check the whole text. Without them, a part that matches is enough.',
      'For a date, an email or a web address, choose the type instead.',
      both,
      empty,
    ],
  },
  items: {
    slug: 'items',
    name: 'Items',
    word: 'items',
    group: 'value',
    for: 'Lists',
    says: 'What each item of the list has to be. Every item follows the same rules.',
    example: {
      schema: trip({
        hotels: {
          type: 'array',
          items: {
            type: 'object',
            requiredProperties: ['name'],
            properties: { name: { type: 'string' }, nights: { type: 'integer', minimum: 1 } },
          },
        },
      }),
      fits: [{ trip: { hotels: [{ name: 'Sora Inn', nights: 3 }] } }],
      breaks: [{ trip: { hotels: [{ nights: 3 }] } }],
      because: 'The first item has no name.',
    },
    details: [
      'An item can be one value, or a group with parts of its own.',
      '`requiredProperties` names the parts that every item needs.',
      'A message names the exact item, such as `trip/hotels/0/name`. The first item is 0.',
      'Without this rule, T3X does not look inside the list.',
    ],
  },
  itemKey: {
    slug: 'unique-by',
    name: 'Unique by',
    word: 'itemKey',
    group: 'value',
    for: 'Lists of groups',
    says: 'Every item has this part, and no two items have the same one.',
    example: {
      schema: trip({
        hotels: {
          type: 'array',
          itemKey: 'name',
          items: { type: 'object', properties: { name: { type: 'string' } } },
        },
      }),
      fits: [{ trip: { hotels: [{ name: 'Sora Inn' }, { name: 'Umi House' }] } }],
      breaks: [{ trip: { hotels: [{ name: 'Sora Inn' }, { name: 'Sora Inn' }] } }],
      because: 'Two hotels have the same name.',
    },
    details: [
      'The part becomes the name of the item, so a change says which item it is about.',
      'An item without this part breaks the rule too.',
      'This word is from T3X. Other JSON Schema tools skip it.',
    ],
  },
  required: {
    slug: 'required',
    name: 'Required',
    word: 'requiredSlots',
    group: 'place',
    for: 'Fields and sections',
    says: 'The field or section has to be there.',
    example: {
      schema: {
        nodes: { trip: { requiredSlots: ['start'], slots: { start: { type: 'string' } } } },
      },
      fits: [{ trip: { start: '2027-04-10' } }],
      breaks: [{ trip: {} }],
      because: 'The trip has no start.',
    },
    details: [
      'A section lists its required fields in `requiredSlots`. A section itself says `required: true`.',
      'A required field inside an optional section is only needed when the section is there.',
      'An empty text is a value. Add Minimum length 1 when it must say something.',
      'A field without this rule is Optional.',
    ],
  },
  expected: {
    slug: 'expected',
    name: 'Expected',
    word: 'warn: requiredSlots',
    group: 'place',
    for: 'Fields and sections',
    says: 'The field should be there. Without it T3X warns, and the commit still works.',
    example: {
      schema: {
        nodes: {
          trip: { warn: { requiredSlots: ['goal'] }, slots: { goal: { type: 'string' } } },
        },
      },
      fits: [{ trip: { goal: 'See Kyoto' } }],
      breaks: [{ trip: {} }],
      because: 'A warning: the trip has no goal.',
    },
    details: [
      'It is Required that only warns.',
      'Use it for something that most documents have, and a few do not.',
    ],
  },
  provenanceRequired: {
    slug: 'source-required',
    name: 'Source required',
    word: 'provenanceRequired',
    group: 'place',
    for: 'Fields',
    says: 'Every value has to say where it comes from, such as a chat, a file or a web page.',
    example: {
      schema: trip({ price: { type: 'string', provenanceRequired: true } }),
      fits: [{ trip: { price: '4200.00 AUD' } }],
      breaks: [{ trip: { price: '4200.00 AUD' } }],
      because: 'Nobody said where the price comes from. The same value with a source fits.',
    },
    details: [
      'It looks at the source and not at the value, so the same value fits with a source and breaks the rule without one.',
      'When only a source is missing, a person can choose Commit without a source and give a reason.',
    ],
  },
  mode: {
    slug: 'other-fields',
    name: 'Other fields',
    word: 'mode',
    group: 'place',
    for: 'Sections and the whole schema',
    says: 'Whether a section takes fields that the schema does not name.',
    example: {
      schema: { ...trip({ start: { type: 'string' } }), mode: 'strict' },
      fits: [{ trip: { start: '2027-04-10' } }],
      breaks: [{ trip: { start: '2027-04-10', weather: 'sunny' } }],
      because: 'The schema has no field called weather.',
    },
    details: [
      '`mode: strict` says Not allowed. Without it, other fields are Allowed and listed as a warning.',
      'It covers everything inside the section. A section inside can choose again.',
      'Not allowed also finds spelling mistakes in names.',
    ],
  },
  repeated: {
    slug: 'repeated-section',
    name: 'Repeated section',
    word: 'repeated',
    group: 'place',
    for: 'Sections',
    says: 'The section holds many entries with names, and each one has the same fields.',
    example: {
      schema: {
        nodes: {
          hotels: {
            repeated: true,
            requiredSlots: ['nights'],
            slots: { nights: { type: 'integer' } },
          },
        },
      },
      fits: [{ hotels: { sora_inn: { nights: 3 }, umi_house: { nights: 2 } } }],
      breaks: [{ hotels: { sora_inn: {} } }],
      because: 'The entry sora_inn has no nights.',
    },
    details: [
      'The name of each entry is its key, so two entries cannot have the same name.',
      'A rule between fields can look at every entry, with `at: hotels/*`.',
      'It cannot have sections inside.',
    ],
  },
  compare: {
    slug: 'compare',
    name: 'Compare',
    word: 'kind: condition',
    group: 'between',
    for: 'Two fields',
    says: 'One value has to come after, before, above or below another value, or be the same.',
    example: {
      schema: {
        ...trip({
          start: { type: 'string', format: 'date' },
          end: { type: 'string', format: 'date' },
        }),
        rules: [
          {
            id: 'dates',
            kind: 'condition',
            at: 'trip',
            check: 'on_or_after',
            fields: ['end', 'start'],
          },
        ],
      },
      fits: [{ trip: { start: '2027-04-10', end: '2027-04-24' } }],
      breaks: [{ trip: { start: '2027-04-10', end: '2027-04-01' } }],
      because: 'The trip ends before it starts.',
    },
    details: [
      'Dates and times: `on_or_after`, `after`, `on_or_before`, `before`.',
      'Numbers: `at_least`, `more_than`, `at_most`, `less_than`. Any two values: `same_as`.',
      'Read it as a sentence: first field, comparison, second field.',
      'When one of the two values is missing, the rule holds.',
      'It stops a commit, or only warns with `level: warn`.',
    ],
  },
  needed_when: {
    slug: 'needed-when',
    name: 'Needed when',
    word: 'kind: needed_when',
    group: 'between',
    for: 'Two fields',
    says: 'A field has to be there only when another field has a certain value.',
    example: {
      schema: {
        ...trip({ status: { enum: ['to_book', 'booked', 'paid'] }, reference: { type: 'string' } }),
        rules: [
          {
            id: 'reference',
            kind: 'needed_when',
            at: 'trip',
            field: 'reference',
            when: 'status',
            is: ['booked', 'paid'],
          },
        ],
      },
      fits: [{ trip: { status: 'to_book' } }, { trip: { status: 'booked', reference: 'JX-2041' } }],
      breaks: [{ trip: { status: 'booked' } }],
      because: 'The trip is booked and has no reference.',
    },
    details: [
      'More than one value in `is` means "or": booked or paid.',
      'Without `is`, the field is needed as soon as the other one is filled in.',
      'Both fields are in the same section.',
      'It stops a commit, or only warns with `level: warn`.',
    ],
  },
  points_to: {
    slug: 'points-to',
    name: 'Points to',
    word: 'check: points_to',
    group: 'between',
    for: 'A field and a list',
    says: 'The value has to be the name of something that is in a list or a repeated section.',
    example: {
      schema: {
        nodes: {
          trip: { slots: { hotel: { type: 'string' } } },
          hotels: { repeated: true, slots: { nights: { type: 'integer' } } },
        },
        rules: [
          {
            id: 'hotel',
            kind: 'condition',
            at: 'trip',
            check: 'points_to',
            fields: ['hotel', '/hotels'],
          },
        ],
      },
      fits: [{ trip: { hotel: 'sora_inn' }, hotels: { sora_inn: { nights: 3 } } }],
      breaks: [{ trip: { hotel: 'umi_house' }, hotels: { sora_inn: { nights: 3 } } }],
      because: 'There is no hotel called umi_house.',
    },
    details: [
      'In a list of groups, the third name says which part to look in: `[hotel, /hotels, name]`.',
      'A name that starts with a slash starts at the top of the document.',
      'When the list changes, the rule is checked again. A hotel that is still used cannot just go.',
      'It stops a commit, or only warns with `level: warn`.',
    ],
  },
  own_function: {
    slug: 'own-function',
    name: 'Own function',
    word: 'functions',
    group: 'between',
    for: 'Any fields',
    says: 'A rule of your own, for what no other rule can say.',
    example: {
      schema: {
        ...trip({
          start: { type: 'string', format: 'date' },
          end: { type: 'string', format: 'date' },
          rest_day: { type: 'string', format: 'date' },
        }),
        rules: [
          {
            id: 'rest',
            kind: 'condition',
            at: 'trip',
            check: 'long_trip_rest',
            fields: ['start', 'end', 'rest_day'],
          },
        ],
        functions: {
          long_trip_rest: {
            says: 'A trip of more than 14 days needs a rest day.',
            takes: ['from', 'to', 'rest'],
            check: {
              or: [
                { '<=': [{ days_between: [{ var: 'from' }, { var: 'to' }] }, 14] },
                { '!!': { var: 'rest' } },
              ],
            },
            examples: {
              fits: [['2027-04-10', '2027-04-12', null]],
              breaks: [['2027-04-01', '2027-04-30', null]],
            },
          },
        },
      },
      fits: [{ trip: { start: '2027-04-10', end: '2027-04-12' } }],
      breaks: [{ trip: { start: '2027-04-01', end: '2027-04-30' } }],
      because: 'The trip has 29 days between start and end, and no rest day.',
    },
    details: [
      'It is data in the style of JSON Logic and never a script. It cannot repeat itself, reach the network or change a value.',
      'It brings examples that fit and that break it. T3X runs them first, and refuses a function that answers wrong.',
      'This is the only place where a rule can use "or" between different questions.',
      'When a value is missing, the rule holds.',
      'Use another rule first. This one is for the unusual case.',
    ],
  },
  required_relation: {
    slug: 'required-relation',
    name: 'Required relation',
    word: 'kind: required_relation',
    group: 'between',
    for: 'Two sections',
    says: 'Two parts of the document need a named connection between them.',
    example: {
      schema: {
        nodes: {
          problem: { slots: { text: { type: 'string' } } },
          solution: { slots: { text: { type: 'string' } } },
        },
        relationTypes: { solves: { from: 'solution', to: 'problem' } },
        rules: [
          {
            id: 'solved',
            kind: 'required_relation',
            relationType: 'solves',
            from: 'solution',
            to: 'problem',
          },
        ],
      },
      fits: [{ problem: { text: 'Late trains' }, solution: { text: 'Book earlier' } }],
      breaks: [{ problem: { text: 'Late trains' }, solution: { text: 'Book earlier' } }],
      because: 'Nothing says that the solution solves the problem.',
    },
    details: [
      'The kind of connection, such as solves, comes from the Relations of the schema.',
      'It looks at the connections and not at the values, so the same values fit once the connection is there.',
      'With `/*` it looks at the entries of a repeated section, and asks for at least one connection.',
    ],
  },
};

/** YAML that reads well in a small place: a part stands on one line when it fits there. */
export function shortYaml(value: unknown, width = 76, indent = 0): string {
  const lead = ' '.repeat(indent);
  const line = (item: unknown) =>
    dump(item, { flowLevel: 0, lineWidth: -1, noRefs: true }).trimEnd();
  if (!value || typeof value !== 'object' || !Object.keys(value).length) return lead + line(value);
  return Object.entries(value)
    .map(([key, item]) => {
      const name = Array.isArray(value) ? '-' : `${line(key)}:`;
      const short = `${lead}${name} ${line(item)}`;
      const nested = item !== null && typeof item === 'object' && Object.keys(item).length > 0;
      // The outer parts keep their own lines, because they show where the rule stands.
      const outer =
        nested &&
        !Array.isArray(item) &&
        ['nodes', 'slots'].some((part) => key === part || part in item);
      if (!nested || (!outer && short.length <= width)) return short;
      const inside = shortYaml(item, width, indent + 2);
      return Array.isArray(value)
        ? `${lead}- ${inside.slice(indent + 2)}`
        : `${lead}${name}\n${inside}`;
    })
    .join('\n');
}
