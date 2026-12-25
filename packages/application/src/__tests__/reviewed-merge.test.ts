import {
  createRepositorySemanticState,
  createYOpsState,
  describeTransitionObject,
  yvalueToTrees,
} from '@t3x-dev/core';
import { definitionOf, replay } from '@t3x-dev/transition';
import { describe, expect, it } from 'vitest';
import {
  createReviewedDocumentMergeEffect,
  createReviewedSemanticMergeEffect,
  reviewedMergeMutationDrivers,
} from '../repository/reviewed-merge';

const state = (slots: Record<string, string>) =>
  createRepositorySemanticState({
    trees: yvalueToTrees({ candidate: { requirements: { title: 'Study', ...slots } } }),
    relations: [],
  });
const input = {
  target: state({ advantage: 'Useful' }),
  source: state({ owner: 'Ada' }),
  mergeBase: state({}),
  decisions: {
    conflictResolutions: {},
    keepFromSource: [],
    keepFromTarget: [],
    keepRelationsFromSource: true,
    keepRelationsFromTarget: true,
  },
  rootKey: 'candidate',
  commands: [
    {
      kind: 'set' as const,
      path: 'content/trees/[key=candidate]/children/[key=requirements]/slots/title',
      value: 'New',
    },
  ],
};

describe('reviewed semantic merge application adapter', () => {
  it('replays both project-qualified references through a reviewed migration', () => {
    const stateWithRelation = (to_project: string) =>
      createRepositorySemanticState({
        trees: yvalueToTrees({ candidate: { requirements: { title: 'Study' } } }),
        relations: [{ from: 'candidate', to: 'b', type: 'depends', to_project }],
      });
    const source = stateWithRelation('x'),
      target = stateWithRelation('y');
    const merged = createReviewedSemanticMergeEffect({ ...input, source, target });
    expect(merged.effect.driver.protocolVersion).toBe('2');
    expect(merged.content.relations.map((r) => r.to_project)).toEqual(['x', 'y']);
    expect(
      replay(
        target,
        definitionOf(merged.effect),
        new Map([
          ['merge-base', input.mergeBase],
          ['merge-source', source],
        ]),
        reviewedMergeMutationDrivers
      )
    ).toEqual(merged.result);
  });

  it('composes native merge and explicit migration into a deterministic Effect with exact parent inputs', () => {
    const merged = createReviewedSemanticMergeEffect(input);
    expect(createReviewedSemanticMergeEffect(input)).toEqual(merged);
    expect(merged.effect.inputs).toEqual(
      expect.arrayContaining([
        { role: 'merge-base', object: describeTransitionObject(input.mergeBase) },
        { role: 'merge-source', object: describeTransitionObject(input.source) },
      ])
    );
    expect(merged.content.trees[0]?.children[0]?.slots).toEqual({
      title: 'New',
      owner: 'Ada',
      advantage: 'Useful',
    });
    expect(
      replay(
        input.target,
        definitionOf(merged.effect),
        new Map([
          ['merge-base', input.mergeBase],
          ['merge-source', input.source],
        ]),
        reviewedMergeMutationDrivers
      )
    ).toEqual(merged.result);
  });

  it('rejects substituted source inputs, operations outside content and malformed commands', () => {
    const merged = createReviewedSemanticMergeEffect(input);
    expect(() =>
      replay(
        input.target,
        definitionOf(merged.effect),
        new Map([
          ['merge-base', input.mergeBase],
          ['merge-source', state({ owner: 'Substituted' })],
        ]),
        reviewedMergeMutationDrivers
      )
    ).toThrow();
    expect(() =>
      createReviewedSemanticMergeEffect({
        ...input,
        commands: [{ kind: 'set', path: 'domain', value: 'forged' }],
      })
    ).toThrow(/inside content/);
    expect(() =>
      createReviewedSemanticMergeEffect({
        ...input,
        commands: [{ kind: 'shell', path: 'content' }] as never,
      })
    ).toThrow(/Invalid merge migration command/);
    expect(() =>
      createReviewedSemanticMergeEffect({
        ...input,
        commands: [{ kind: 'move', from: 'content/missing', to: 'content/new' }],
      })
    ).toThrow();
  });
});

describe('reviewed ordinary document merge', () => {
  const doc = (title: string, owner: string) =>
    createYOpsState({
      candidate: { task: { title, owner } },
      label: '周会计划',
      done: false,
      count: 0,
      tags: ['A', 'B'],
      note: null,
    });
  const ordinary = {
    decisions: input.decisions,
    commands: [],
    rootKey: null,
    mergeBase: doc('Draft', 'Ada'),
    source: doc('Archive', 'Ada'),
    target: doc('Draft', 'Bo'),
  };

  it('replays native inputs and preserves disjoint edits, arrays, null and falsey root fields', () => {
    const merged = createReviewedDocumentMergeEffect(ordinary);
    expect(merged.result).toEqual(doc('Archive', 'Bo'));
    expect(merged.effect.driver.protocolVersion).toBe('3');
    expect(merged.effect.base).toEqual(describeTransitionObject(ordinary.target));
    const resolved = new Map([
      ['merge-base', ordinary.mergeBase],
      ['merge-source', ordinary.source],
    ]);
    expect(
      replay(ordinary.target, definitionOf(merged.effect), resolved, reviewedMergeMutationDrivers)
    ).toEqual(merged.result);
    for (const role of ['merge-base', 'merge-source']) {
      expect(() =>
        replay(
          ordinary.target,
          definitionOf(merged.effect),
          new Map(resolved).set(role, ordinary.target),
          reviewedMergeMutationDrivers
        )
      ).toThrow();
    }
    expect(() =>
      createReviewedDocumentMergeEffect({
        ...ordinary,
        expectedTarget: describeTransitionObject(ordinary.mergeBase),
      })
    ).toThrow(/target changed/);
  });

  it('requires an explicit resolution on a native field and respects both sides of that decision', () => {
    const conflict = { ...ordinary, target: doc('Send', 'Ada') };
    expect(() => createReviewedDocumentMergeEffect(conflict)).toThrow(/missing: candidate\/task/);
    for (const side of ['source', 'target'] as const) {
      const resolved = createReviewedDocumentMergeEffect({
        ...conflict,
        decisions: { ...ordinary.decisions, conflictResolutions: { 'candidate/task': side } },
      });
      expect(resolved.result).toEqual(conflict[side]);
    }
  });

  it('migrates only below the reviewed root', () => {
    const edits = [{ kind: 'set' as const, path: 'candidate/task/title', value: 'Done' }];
    expect(
      createReviewedDocumentMergeEffect({ ...ordinary, rootKey: 'candidate', commands: edits })
        .result
    ).toEqual(doc('Done', 'Bo'));
    expect(() => createReviewedDocumentMergeEffect({ ...ordinary, commands: edits })).toThrow(
      /bound root/
    );
    expect(() =>
      createReviewedDocumentMergeEffect({
        ...ordinary,
        rootKey: 'candidate',
        commands: [{ ...edits[0]!, path: 'label' }],
      })
    ).toThrow(/inside candidate/);
  });

  it('rejects foreign, mixed and ambiguous shapes without broadening the existing semantic driver', () => {
    for (const source of [
      input.source,
      createYOpsState({ domain: 'other' }),
      createYOpsState({ $: { title: 'Ambiguous' } }),
      createYOpsState({ 'a/b': {} }),
    ]) {
      expect(() => createReviewedDocumentMergeEffect({ ...ordinary, source })).toThrow();
    }
    expect(() =>
      createReviewedSemanticMergeEffect({ ...ordinary, rootKey: 'candidate' })
    ).toThrow();
    expect(() => createReviewedDocumentMergeEffect({ ...input, commands: [] })).toThrow();
    expect(() =>
      createReviewedDocumentMergeEffect({
        ...ordinary,
        mergeBase: createYOpsState({ candidate: {} }),
        source: createYOpsState({ candidate: { task: 'Field' } }),
        target: createYOpsState({ candidate: { task: { title: 'Node' } } }),
        decisions: { ...input.decisions, keepFromTarget: ['candidate/task'] },
      })
    ).toThrow(/lossless document/);
  });
});
