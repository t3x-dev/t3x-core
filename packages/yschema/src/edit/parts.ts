/** A schema, or a piece of one, as plain data. It may be unfinished while somebody edits it. */
export type Definition = Record<string, unknown>;
export type PartKind = 'node' | 'slot';
/** An error blocks. A warning only tells. */
export type RuleLevel = 'error' | 'warn';

/** One section (`node`) or field (`slot`) of a schema, with the place where it stands. */
export interface SchemaPart {
  /** Its own key. A section and a field can have the same `semanticPath`, never the same key. */
  path: string;
  parentPath: string | null;
  location: string[];
  owner: string[];
  /** The place as a person writes it, such as `trip/start`. */
  semanticPath: string;
  depth: number;
  kind: PartKind;
  name: string;
  definition: Definition;
  required: boolean;
  /** Required as a warning. */
  expected?: boolean;
  expandable: boolean;
}

export function record(value: unknown): Definition {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Definition) : {};
}

const holds = (value: unknown, name: string) => Array.isArray(value) && value.includes(name);

/** Every section and field, each section right before what it holds. */
export function schemaParts(schema: Definition): SchemaPart[] {
  const parts: SchemaPart[] = [];
  function visit(
    nodes: Definition,
    container: string[],
    parent: string | null,
    prefix: string,
    depth: number
  ) {
    for (const [name, value] of Object.entries(nodes)) {
      const definition = record(value);
      const location = [...container, name];
      const path = JSON.stringify(location);
      const semanticPath = prefix ? `${prefix}/${name}` : name;
      const slots = record(definition.slots);
      const children = record(definition.children);
      const warn = record(definition.warn);
      parts.push({
        path,
        parentPath: parent,
        location,
        owner: container,
        semanticPath,
        depth,
        kind: 'node',
        name,
        definition,
        required: definition.required === true,
        ...(definition.required !== true && warn.required === true && { expected: true }),
        expandable: !!(Object.keys(slots).length || Object.keys(children).length),
      });
      for (const [slotName, slot] of Object.entries(slots)) {
        const required = holds(definition.requiredSlots, slotName);
        const slotLocation = [...location, 'slots', slotName];
        parts.push({
          path: JSON.stringify(slotLocation),
          parentPath: path,
          location: slotLocation,
          owner: location,
          semanticPath: `${semanticPath}/${slotName}`,
          depth: depth + 1,
          kind: 'slot',
          name: slotName,
          definition: record(slot),
          required,
          ...(!required && holds(warn.requiredSlots, slotName) && { expected: true }),
          expandable: false,
        });
      }
      visit(children, [...location, 'children'], path, semanticPath, depth + 1);
    }
  }
  visit(record(schema.nodes), ['nodes'], null, '', 0);
  return parts;
}

/** The same mapping with one key changed. Without a value, the key goes. */
export function withKey(value: Definition, key: string, next: unknown): Definition {
  const { [key]: _old, ...rest } = value;
  if (next === undefined) return rest;
  return Object.hasOwn(value, key) ? { ...value, [key]: next } : { ...rest, [key]: next };
}
