import { isStep, pathOfPlace, pathsOfStep, type Step } from '@t3x-dev/yops';

export function operationLabel(operation: unknown, index: number): string {
  if (!isRecord(operation)) return `Change ${index + 1}`;
  if (isStep(operation)) return stepLabel(operation);
  const keyed = Object.entries(operation).find(
    ([key, value]) => ['set', 'assert', 'delete', 'insert', 'move'].includes(key) && isRecord(value)
  );
  if (keyed)
    return operationLabel({ op: keyed[0], ...(keyed[1] as Record<string, unknown>) }, index);
  const op = typeof operation.op === 'string' ? operation.op.toUpperCase() : 'CHANGE';
  const path = Array.isArray(operation.path)
    ? operation.path.map(String).join('/')
    : typeof operation.path === 'string'
      ? operation.path
      : `#${index + 1}`;
  return `${op} ${path}`;
}

export function operationDetail(operation: unknown): string {
  if (!isRecord(operation)) return JSON.stringify(operation);
  if (isStep(operation)) return stepDetail(operation);
  const keyed = Object.entries(operation).find(
    ([key, value]) => ['set', 'assert', 'delete', 'insert', 'move'].includes(key) && isRecord(value)
  );
  if (keyed) return operationDetail({ op: keyed[0], ...(keyed[1] as Record<string, unknown>) });
  if (operation.op === 'assert' && typeof operation.exists === 'boolean')
    return operation.exists
      ? 'Must exist before applying this change.'
      : 'Must be absent before applying this change.';
  if ('expect' in operation && 'value' in operation) {
    return `${JSON.stringify(operation.expect)} → ${JSON.stringify(operation.value)}`;
  }
  if ('value' in operation) return `Value: ${JSON.stringify(operation.value)}`;
  return JSON.stringify(operation);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stepLabel(step: Step): string {
  const [word] = ['set', 'add', 'remove', 'rename', 'move'].filter((name) =>
    Object.hasOwn(step, name)
  );
  const place = pathsOfStep(step)[0] || 'document';
  return `${word!.toUpperCase()} ${place}`;
}

function stepDetail(step: Step): string {
  const json = (value: unknown) => JSON.stringify(value);
  if ('set' in step)
    return Object.hasOwn(step, 'was')
      ? `${json(step.was)} → ${json(step.to)}`
      : `Value: ${json(step.to)}`;
  if ('add' in step) return `Value: ${json(step.add)}`;
  if ('remove' in step) return Object.hasOwn(step, 'was') ? `Value: ${json(step.was)}` : '';
  if ('rename' in step) return `New name: ${json(step.to)}`;
  const beside = (['before', 'after'] as const).flatMap((side) =>
    step[side] === undefined ? [] : [`${side} ${pathOfPlace(step[side])}`]
  );
  const into = step.in === undefined ? [] : [`to ${pathOfPlace(step.in) || 'document'}`];
  return [...into, ...(step.name === undefined ? [] : [`as ${step.name}`]), ...beside].join(', ');
}
