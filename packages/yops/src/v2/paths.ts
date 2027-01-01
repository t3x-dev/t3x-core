import { tryParsePath } from '../paths';
import type { Step } from './apply';
import { fieldStep, type Place, readItemStep, readPlace } from './place';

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

/** The places that a step touches, as paths of version 1. */
export function pathsOfStep(step: Step): string[] {
  const inside = (container: Place, name?: string) =>
    pathOfPlace(name === undefined ? container : `${container}/${fieldStep(name)}`);
  if ('add' in step) return [inside(step.in, step.name)];
  if ('set' in step) return [pathOfPlace(step.set)];
  if ('remove' in step) return [pathOfPlace(step.remove)];
  if ('rename' in step) return [pathOfPlace(step.rename)];
  const last = readPlace(step.move);
  const name = step.name ?? ('steps' in last ? last.steps.at(-1) : undefined);
  const list = name === undefined || /^\d+$/.test(name) || readItemStep(name) !== undefined;
  return [
    pathOfPlace(step.move),
    ...(step.in === undefined ? [] : [inside(step.in, list ? undefined : name)]),
  ];
}
