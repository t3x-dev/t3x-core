import type { MergeDecision, TreeNode } from '@t3x-dev/core';
import { describe, expect, it } from 'vitest';
import { prepareCheckedMerge } from '../repository/merge-paths';

const node = (key: string, a = 1, children: TreeNode[] = []): TreeNode => ({
  key,
  slots: { a },
  children,
});
const doc = (...trees: TreeNode[]) => ({ trees, relations: [] });
const choose = (
  conflictResolutions: MergeDecision['conflictResolutions'],
  keepFromSource: string[] = []
): MergeDecision => ({
  conflictResolutions,
  keepFromSource,
  keepFromTarget: [],
  keepRelationsFromSource: true,
  keepRelationsFromTarget: true,
});

describe('new repository merge path checks', () => {
  const r = node('r');
  const p = node('p');
  const nested = node('p', 1, [r]);
  const top = (child: TreeNode) => node('top', 1, [child]);

  it('requires local endpoints on both sides, including explicitly scoped paths', () => {
    const relation = { from: 'p', to: 'r', type: 'depends' };
    const source = { ...doc(p, r), relations: [relation] };
    const { validatePaths } = prepareCheckedMerge(doc(), source, doc(), 'here');
    expect(() => validatePaths(choose({}, ['r']))).toThrow('Missing local source "p"');
    expect(() => validatePaths(choose({}, ['p']))).toThrow('Missing local target "r"');
    expect(() =>
      validatePaths({ ...choose({}, ['p']), keepRelationsFromSource: false })
    ).not.toThrow();
    expect(() =>
      prepareCheckedMerge(
        doc(),
        { ...doc(p), relations: [{ ...relation, to_project: 'here' }] },
        doc(),
        'here'
      ).validatePaths()
    ).toThrow('Missing local target');
    expect(() =>
      prepareCheckedMerge(
        doc(),
        { ...doc(p), relations: [{ ...relation, to_project: 'elsewhere' }] },
        doc(),
        'here'
      ).validatePaths()
    ).not.toThrow();
    expect(() =>
      prepareCheckedMerge(
        doc(),
        { ...doc(r), relations: [{ ...relation, from_project: 'elsewhere' }] },
        doc(),
        'here'
      ).validatePaths()
    ).not.toThrow();
  });

  it('detects duplicates before indexing each input, including the common ancestor', () => {
    expect(() => prepareCheckedMerge(doc(r, r), doc(), doc())).toThrow(
      'Duplicate path "r" in merge base'
    );
    expect(() => prepareCheckedMerge(doc(), doc(node('p', 1, [r, r])), doc())).toThrow(
      'Duplicate path "p/r" in source'
    );
    expect(() => prepareCheckedMerge(doc(), doc(), doc(r, r))).toThrow(
      'Duplicate path "r" in target'
    );
    expect(() =>
      prepareCheckedMerge(doc(), doc(nested, top(r)), doc()).validatePaths()
    ).not.toThrow();
  });

  it('checks both and nested edits before reconstructing nodes', () => {
    const { validatePaths } = prepareCheckedMerge(doc(p), doc(node('p', 2)), doc(node('p', 3)));
    expect(() => validatePaths(choose({ p: 'both' }))).toThrow('Duplicate path "p"');
    expect(() => validatePaths(choose({ p: { edit: node('p', 4, [r, r]) } }))).toThrow(
      'Duplicate path "p/r"'
    );
    expect(() => validatePaths(choose({ p: { edit: nested } }))).not.toThrow();
    const child = (v: number) => doc(node('p', 1, [node('r', v)]));
    expect(() =>
      prepareCheckedMerge(child(1), child(2), child(3)).validatePaths(choose({ 'p/r': 'both' }))
    ).toThrow('Duplicate path "p/r"');
  });

  it('does not let custom children overwrite independently retained paths', () => {
    const { validatePaths } = prepareCheckedMerge(
      doc(nested),
      doc(node('p', 2, [r])),
      doc(node('p', 3, [r]))
    );
    expect(() => validatePaths(choose({ p: { edit: nested } }))).toThrow('Duplicate path "p/r"');
    expect(() => validatePaths(choose({ p: { edit: node('p', 4) } }))).not.toThrow();
  });

  it('requires every ancestor for defaults and explicit subsets on either side', () => {
    const { validatePaths } = prepareCheckedMerge(doc(), doc(top(nested)), doc());
    expect(() => validatePaths(choose({}, ['top', 'top/p/r']))).toThrow(
      'Missing parent "top/p" for "top/p/r"'
    );
    expect(() => validatePaths(choose({}, ['top/p', 'top/p/r']))).toThrow('Missing parent "top"');
    expect(() => validatePaths(choose({}, ['top', 'top/p', 'top/p/r']))).not.toThrow();
    expect(() => prepareCheckedMerge(doc(p), doc(), doc(nested)).validatePaths()).toThrow(
      'Missing parent "p" for "p/r"'
    );
    expect(() => prepareCheckedMerge(doc(p), doc(nested), doc()).validatePaths()).toThrow(
      'Missing parent "p" for "p/r"'
    );
  });

  it('allows partial saves and explicit removal of a subtree, not a stranded child', () => {
    const { validatePaths } = prepareCheckedMerge(doc(p), doc(node('p', 2, [r])), doc());
    expect(() => validatePaths(choose({}, ['p/r']))).not.toThrow();
    expect(() => validatePaths(choose({ p: 'target' }, ['p/r']))).toThrow('Missing parent "p"');
    expect(() => validatePaths(choose({ p: 'target' }))).not.toThrow();
    expect(() => validatePaths(choose({ p: 'source' }, ['p/r']))).not.toThrow();
  });
});
