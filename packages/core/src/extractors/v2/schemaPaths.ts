import { generatePromptContract, isItemKey, type YSchema } from '@t3x-dev/yschema';

/** The schema bound to the document being written, and the document root that holds it. */
export interface ExtractionSchema {
  definition: YSchema;
  rootKey: string;
}

const own = (value: object | undefined, name: string) =>
  // biome-ignore lint/suspicious/noPrototypeBuiltins: core targets ES2021 without Object.hasOwn.
  value !== undefined && Object.prototype.hasOwnProperty.call(value, name);

/**
 * Whether the schema places content at this exact path. Such a path keeps its spelling, so
 * `compose/services/my-app` is not rewritten to match the names chosen for free-form notes.
 */
export function isDeclaredPath({ definition, rootKey }: ExtractionSchema, path: string): boolean {
  const segments = path.split('/');
  if (segments[0] === rootKey) segments.shift();
  if (segments.length === 0) return false;
  let nodes = definition.nodes;
  for (let index = 0; index < segments.length; index++) {
    const key = segments[index] as string;
    if (!own(nodes, key)) return false;
    const node = nodes[key]!;
    let rest = segments.slice(index + 1);
    if (node.repeated && rest.length > 0) {
      if (!isItemKey(rest[0])) return false;
      rest = rest.slice(1);
    }
    if (rest.length === 0) return true;
    if (rest.length === 1 && own(node.slots, rest[0] as string)) return true;
    if (node.repeated || node.children === undefined || node.children === 'any') return false;
    nodes = node.children;
  }
  return false;
}

/** Tell the model the exact names the schema expects. */
export function schemaPathGuidance({ definition, rootKey }: ExtractionSchema): string {
  const contract = generatePromptContract(definition);
  const lines = contract.nodes.map((node) => {
    const path = `${rootKey}/${node.path}`;
    if (node.value) return `- ${rootKey}: field ${node.value.key}`;
    const fields = node.slots.map((slot) => slot.key).join(', ');
    return `- ${path}${node.repeated ? '/<name>' : ''}${fields ? `: fields ${fields}` : ''}`;
  });
  return [
    'The document follows a schema. Use these paths and field names with their exact spelling,',
    'and keep each <name> as the source writes it, for example my-app:',
    ...lines,
  ].join('\n');
}
