import type { NodeSchema, SlotSchema, YSchema } from './types';

const own = <T>(values: Record<string, T> | undefined, name: string): T | undefined =>
  values && Object.hasOwn(values, name) ? values[name] : undefined;

function inSlot(slot: SlotSchema | undefined, [step, ...rest]: readonly string[]) {
  if (!slot || step === undefined) return slot?.itemKey;
  return inSlot(slot.items ?? own(slot.properties, step), rest);
}

function inNode(node: NodeSchema | undefined, path: readonly string[]): string | undefined {
  const [step, ...rest] = node?.repeated ? path.slice(1) : path;
  if (!node) return undefined;
  if (step === undefined) return node.value?.itemKey;
  const slot = own(node.slots, step);
  if (slot) return inSlot(slot, rest);
  return node.children === 'any' ? undefined : inNode(own(node.children, step), rest);
}

/**
 * The field that names the items of the list at this place, which the schema calls "Unique by".
 * The path starts below the root of the schema. A list item counts as one step.
 */
export function itemFieldAt(schema: YSchema, path: readonly string[]): string | undefined {
  const [name, ...rest] = path;
  return name === undefined ? undefined : inNode(own(schema.nodes, name), rest);
}
