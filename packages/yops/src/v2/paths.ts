import { parsePath, tryParsePath } from '../paths';
import type { Step } from './apply';
import { fieldStep, itemStep, type Place, readItemStep, readPlace } from './place';

const PLAIN = /^[^/[\]="\\]+$/;
const fieldPath = (name: string) =>
  PLAIN.test(name) ? name : `"${name.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/**
 * A place as a path of version 1, for pages and records that still name things that way. An item
 * that such a path cannot name is shown by its list.
 */
export function pathOfPlace(place: Place): string {
  const read = readPlace(place);
  if ('code' in read) return place;
  const path: string[] = [];
  for (const step of read.steps) {
    const item = readItemStep(step);
    if (!item) {
      path.push(/^\d+$/.test(step) ? `[${step}]` : fieldPath(step));
      continue;
    }
    const written = `[${item.field ?? ''}=${item.value}]`;
    const parsed = tryParsePath(written);
    if (!parsed.ok || parsed.segments.length !== 1 || parsed.segments[0]!.type !== 'match') break;
    path.push(written);
  }
  return path.join('/');
}

/** A path of version 1 as a place. Its item names are text, as they are written in the path. */
export function placeOfPath(path: string): Place {
  return parsePath(path)
    .map((segment) =>
      segment.type === 'key'
        ? `/${fieldStep(segment.value)}`
        : segment.type === 'index'
          ? `/${segment.value}`
          : `/${itemStep({ field: segment.key, value: segment.value })}`
    )
    .join('');
}

const inside = (container: Place, name?: string) =>
  name === undefined ? container : `${container}/${fieldStep(name)}`;

/** The name that a moved field has in its new section. Nothing for an item of a list. */
function movedName(step: Extract<Step, { move: Place }>): string | undefined {
  if (step.name !== undefined) return step.name;
  const read = readPlace(step.move);
  const name = 'steps' in read ? read.steps.at(-1) : undefined;
  return name === undefined || /^\d+$/.test(name) || readItemStep(name) ? undefined : name;
}

/**
 * Where a field was and is after a rename or a move. Nothing for other steps, and nothing for an
 * item of a list, because its new number depends on the document.
 */
export function relocationOfStep(step: Step): { from: Place; to: Place } | undefined {
  if ('rename' in step) {
    const at = step.rename.lastIndexOf('/');
    if (at < 0 || typeof step.to !== 'string' || readItemStep(step.rename.slice(at + 1))) return;
    return { from: step.rename, to: inside(step.rename.slice(0, at), step.to) };
  }
  if (!('move' in step) || step.in === undefined) return;
  const name = movedName(step);
  return name === undefined ? undefined : { from: step.move, to: inside(step.in, name) };
}

/** The places that a step touches, as paths of version 1. */
export function pathsOfStep(step: Step): string[] {
  if ('add' in step) return [pathOfPlace(inside(step.in, step.name))];
  if ('set' in step) return [pathOfPlace(step.set)];
  if ('remove' in step) return [pathOfPlace(step.remove)];
  if ('rename' in step) return [pathOfPlace(step.rename)];
  return [
    pathOfPlace(step.move),
    ...(step.in === undefined ? [] : [pathOfPlace(inside(step.in, movedName(step)))]),
  ];
}
