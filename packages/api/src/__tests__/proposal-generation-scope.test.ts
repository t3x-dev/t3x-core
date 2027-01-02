import { describe, expect, it } from 'vitest';
import { outOfScopeOperation } from '../lib/proposal-generation-trial';

describe('focused edit scope', () => {
  const spec = 'content/trees/[key=candidate]/children/[key=spec]';
  const containers = `${spec}/slots/containers`;
  const set = (path: string) => ({ set: `/${path}`, to: 'new' });

  it('accepts a listed field and a value inside it', () => {
    const operations = [
      set(`${containers}/[name=web]/image`),
      { add: { name: 'MODE', value: 'live' }, in: `/${containers}/[name=web]/env` },
    ];
    expect(outOfScopeOperation([set(containers)], [containers])).toBe(-1);
    expect(outOfScopeOperation(operations, [containers])).toBe(-1);
  });

  it.each([
    ['a sibling field', `${spec}/slots/replicas`],
    ['a field with the same prefix', `${containers}2/0`],
    ['the parent of the field', `${spec}/slots`],
    ['another node', 'content/trees/[key=candidate]/children/[key=metadata]/slots/name'],
  ])('still refuses %s', (_, path) => {
    expect(outOfScopeOperation([set(containers), set(path)], [containers])).toBe(1);
  });

  it('accepts a new section when everything in it is listed', () => {
    const slots = `/${spec}/slots`;
    const added = { add: { cpu: '1', memory: '2' }, in: slots, name: 'limits' };
    const listed = ['cpu', 'memory'].map((name) => `${spec}/slots/limits/${name}`);
    expect(outOfScopeOperation([added], listed)).toBe(-1);
    expect(outOfScopeOperation([added], listed.slice(1))).toBe(0);
  });

  it('does not open existing items when only their collection is listed', () => {
    expect(
      outOfScopeOperation([set(`${spec}/children/[key=a]/slots/title`)], [`${spec}/children`])
    ).toBe(0);
  });
});
