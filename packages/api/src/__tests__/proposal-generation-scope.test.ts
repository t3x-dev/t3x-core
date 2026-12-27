import { describe, expect, it } from 'vitest';
import { outOfScopeOperation } from '../lib/proposal-generation-trial';

describe('focused edit scope', () => {
  const spec = 'content/trees/[key=candidate]/children/[key=spec]';
  const containers = `${spec}/slots/containers`;
  const set = (path: string) => ({ set: { path, value: 'new' } });

  it('accepts a listed field and a value inside it', () => {
    const operations = [
      set(`${containers}/[name=web]/image`),
      { append: { path: `${containers}/[name=web]/env`, value: { name: 'MODE', value: 'live' } } },
    ];
    expect(outOfScopeOperation([set(containers)], [containers])).toBe(-1);
    expect(outOfScopeOperation(operations, [containers])).toBe(-1);
  });

  it.each([
    ['a sibling field', `${spec}/slots/replicas`],
    ['a field with the same prefix', `${containers}2/[0]`],
    ['the parent of the field', `${spec}/slots`],
    ['another node', 'content/trees/[key=candidate]/children/[key=metadata]/slots/name'],
  ])('still refuses %s', (_, path) => {
    expect(outOfScopeOperation([set(containers), set(path)], [containers])).toBe(1);
  });

  it('does not open existing items when only their collection is listed', () => {
    expect(
      outOfScopeOperation([set(`${spec}/children/[key=a]/slots/title`)], [`${spec}/children`])
    ).toBe(0);
  });
});
