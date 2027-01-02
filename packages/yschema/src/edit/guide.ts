/** The list of actions in words, for an AI that calls `editSchema`. A test runs every example. */
export const SCHEMA_ACTION_EXAMPLES = [
  { action: 'add_part', kind: 'node', in: '', name: 'budget', definition: { slots: {} } },
  {
    action: 'add_part',
    kind: 'slot',
    in: 'budget',
    name: 'limit',
    definition: { type: 'number', minimum: 0 },
    required: 'error',
  },
  { action: 'rename_part', at: 'budget/limit', name: 'most' },
  { action: 'move_part', at: 'budget/most', to: 'trip' },
  { action: 'change_part', at: 'trip/most', definition: { description: 'In yen' } },
  { action: 'set_type', at: 'trip/start', type: 'string:date' },
  { action: 'set_rule', at: 'trip/goal', rule: 'maxWords', value: 12 },
  { action: 'set_level', at: 'trip/goal', rule: 'maxWords', level: 'warn' },
  { action: 'remove_rule', at: 'trip/goal', rule: 'maxWords' },
  { action: 'set_rule', at: 'trip/goal', rule: 'required', value: true },
  { action: 'add_value', at: 'trip/status', rule: 'enum', value: 'cancelled' },
  { action: 'remove_value', at: 'trip/status', rule: 'enum', value: 'booked' },
  { action: 'set_detail', at: 'trip/goal', detail: 'description', value: 'Why we go' },
  {
    action: 'add_between',
    rule: {
      id: 'dates',
      kind: 'condition',
      at: 'trip',
      check: 'on_or_after',
      fields: ['end', 'start'],
    },
  },
  { action: 'set_level', id: 'dates', level: 'warn' },
  { action: 'remove_between', id: 'dates' },
  { action: 'remove_part', at: 'budget' },
] as const;

export const SCHEMA_ACTION_GUIDE = [
  'actions is a list of changes that happen in order, all of them or none.',
  'at is a place such as trip/goal. kind (node for a section, slot for a field) is only needed when both have that name. Rules and relations follow a part that is renamed or moved.',
  `One example of each: ${SCHEMA_ACTION_EXAMPLES.map((action) => JSON.stringify(action)).join(' ')}`,
  'set_between replaces a whole rule by its id. set_function and remove_function take the name of an own function, and set_function its value. set_relation takes name and definition, rename_relation name and to, remove_relation name.',
].join(' ');
