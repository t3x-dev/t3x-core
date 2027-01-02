import {
  type AssistantSchemaSettingsInput,
  AssistantSchemaSettingsInputSchema,
} from '@t3x-dev/api-client';
import { compileWorkspaceSchemaDefinition } from '@t3x-dev/core';
import { normalizeYSchemaObject } from '@t3x-dev/yschema';
import {
  type Definition,
  editSchema,
  type PartKind,
  record,
  type SchemaAction,
  schemaParts,
  sharedRules,
} from '@t3x-dev/yschema/edit';

/** The own function of a rule travels inside the rule, so that a person decides both at once. */
function withFunction(rule: Definition, functions: Definition): Definition {
  const own = typeof rule.check === 'string' && Object.hasOwn(functions, rule.check);
  return own ? { ...rule, function: functions[rule.check as string] } : rule;
}

/** The own function that comes with a rule. Nobody else's function changes along the way. */
function functionAction(
  rule: Definition,
  own: unknown,
  schema: Definition,
  others: Definition[]
): SchemaAction[] {
  if (own === undefined) return [];
  const name = rule.check;
  if (rule.kind !== 'condition' || typeof name !== 'string')
    throw new TypeError(
      'INVALID_SCHEMA: an own function belongs to a rule of the kind condition, and check is its name'
    );
  const functions = record(schema.functions);
  const before = Object.hasOwn(functions, name) ? functions[name] : undefined;
  if (before !== undefined && JSON.stringify(before) === JSON.stringify(own)) return [];
  if (before !== undefined && others.some((other) => other.check === name))
    throw new TypeError(
      `INVALID_SCHEMA: another rule uses the function ${name}. Give the new function its own name`
    );
  const { fits, breaks } = record(record(own).examples);
  if (!Array.isArray(fits) || !fits.length || !Array.isArray(breaks) || !breaks.length)
    throw new TypeError(
      `INVALID_SCHEMA: the function ${name} needs examples: at least one that fits and one that breaks`
    );
  return [{ action: 'set_function', name, value: own }];
}

/** What a card changes, as actions of the YSchema package. */
function cardActions(input: AssistantSchemaSettingsInput, schema: Definition): SchemaAction[] {
  const [verb, sort] = input.action.split('_');
  const { name, definition, definitionMode, required } = input;
  const unset = input.unsetAttributes ?? [];
  const replace = definitionMode === 'replace';
  const without = (value: Definition) =>
    Object.fromEntries(Object.entries(value).filter(([key]) => !unset.includes(key)));

  if (sort === 'relation') {
    if (verb === 'remove') return [{ action: 'remove_relation', name }];
    const before = replace ? {} : record(record(schema.relationTypes)[name]);
    const next = without({ ...before, ...definition });
    return [{ action: 'set_relation', name, definition: next }];
  }
  if (sort === 'rule') {
    if (verb === 'remove') return [{ action: 'remove_between', id: name }];
    const rules = sharedRules(schema);
    const before = record(rules.find(({ id }) => id === name));
    const next = without({
      ...(replace ? {} : withFunction(before, record(schema.functions))),
      ...definition,
    });
    // Another check leaves the function of the rule behind.
    if (next.check !== before.check && !Object.hasOwn(definition, 'function')) delete next.function;
    const { function: own, ...rule } = { ...next, id: name } as Definition;
    return [
      ...functionAction(
        rule,
        own,
        schema,
        rules.filter(({ id }) => id !== name)
      ),
      verb === 'add' ? { action: 'add_between', rule } : { action: 'set_between', id: name, rule },
    ];
  }

  const kind = sort === 'slot' ? 'slot' : 'node';
  const at = [input.nodePath, name].filter(Boolean).join('/');
  const level = (place: string): SchemaAction[] =>
    kind === 'node' || required === undefined
      ? []
      : required
        ? [{ action: 'set_rule', at: place, kind, rule: 'required', value: true }]
        : [{ action: 'remove_rule', at: place, kind, rule: 'required', level: 'error' }];
  switch (verb) {
    case 'remove':
      return [{ action: 'remove_part', at, kind }];
    case 'rename':
      if (!input.newName || input.newName === name)
        throw new TypeError('Choose a different machine-safe new name.');
      return [{ action: 'rename_part', at, kind, name: input.newName }];
    case 'move': {
      if (input.targetNodePath === undefined) throw new TypeError('Select a destination Node.');
      const to = input.targetNodePath.split('/').filter(Boolean).join('/');
      const newName = input.newName ?? name;
      if (to === input.nodePath && newName === name)
        throw new TypeError('Destination name already exists.');
      const place = [to, newName].filter(Boolean).join('/');
      return [{ action: 'move_part', at, kind, to, name: newName }, ...level(place)];
    }
  }
  const changes = {
    ...definition,
    ...(kind === 'node' && required !== undefined && { required }),
  };
  if (verb === 'add') {
    const part = { kind, in: input.nodePath, name, definition: without(changes) } as const;
    return [{ action: 'add_part', ...part }, ...level(at)];
  }
  // A card that a person confirmed holds the whole definition, so what it leaves out goes.
  const old = replace ? Object.keys(record(findPart(schema, at, kind)?.definition)) : [];
  return [
    { action: 'change_part', at, kind, definition: {}, unset: old },
    { action: 'change_part', at, kind, definition: changes, unset },
    ...level(at),
  ];
}

const findPart = (schema: Definition, at: string, kind: PartKind) =>
  schemaParts(schema).find((part) => part.semanticPath === at && part.kind === kind);

/** One task contract for the card and the generator. Never mutates Base or content. */
export function schemaChangeTarget(baseInput: unknown, raw: AssistantSchemaSettingsInput) {
  const input = AssistantSchemaSettingsInputSchema.parse(raw);
  const base = normalizeYSchemaObject(baseInput) as unknown as Definition;
  const sort = input.action.split('_')[1];
  /** The definition that a card shows, and whether a field is required. */
  const shown = (schema: Definition, name: string, nodePath: string) => {
    if (sort === 'rule') {
      const rule = sharedRules(schema).find(({ id }) => id === name);
      return { definition: rule && withFunction(rule, record(schema.functions)) };
    }
    if (sort === 'relation') {
      const types = record(schema.relationTypes);
      return { definition: Object.hasOwn(types, name) ? record(types[name]) : undefined };
    }
    const at = [nodePath, name].filter(Boolean).join('/');
    const part = findPart(schema, at, sort === 'slot' ? 'slot' : 'node');
    return {
      definition: part?.definition,
      ...(sort === 'slot' && part && { required: part.required }),
    };
  };
  const before = shown(base, input.name, input.nodePath);
  if (input.action.startsWith('add_') ? before.definition : !before.definition)
    throw new TypeError(
      before.definition
        ? 'This definition already exists.'
        : 'The selected definition does not exist.'
    );
  // The compiler checks the result, and says what is missing.
  const result = editSchema(base, cardActions(input, base), { draft: true });
  if (!result.ok) throw new TypeError(result.reason);
  const after = shown(
    result.schema,
    input.newName ?? input.name,
    input.action.startsWith('move_') ? (input.targetNodePath ?? '') : input.nodePath
  );
  return {
    schema: result.schema,
    currentDefinition: before.definition,
    currentRequired: before.required,
    proposedDefinition: record(after.definition),
  };
}

export async function compileConfirmedSchemaChange(
  base: unknown,
  input: AssistantSchemaSettingsInput
) {
  return compileWorkspaceSchemaDefinition(base, schemaChangeTarget(base, input).schema);
}
