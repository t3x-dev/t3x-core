import {
  definitionOf,
  describeProtocolObject,
  digestProtocolObject,
  replay,
} from '@t3x-dev/transition';
import { describe, expect, it } from 'vitest';
import type { MergeDecision, SemanticContent } from '../../semantic/types';
import {
  createRepositorySemanticState,
  createSemanticMergeEffect,
  decodeRepositorySemanticState,
  SEMANTIC_MERGE_DRIVER_SPEC_DIGEST,
  SEMANTIC_MERGE_MUTATION_DRIVER_REF,
  semanticMergeMutationDrivers,
} from '../semanticMergeDriver';

function content(trees: SemanticContent['trees']): SemanticContent {
  return { trees, relations: [] };
}

const mergeBase = createRepositorySemanticState(
  content([{ key: 'shared', slots: { value: 'base' }, children: [] }])
);
const source = createRepositorySemanticState(
  content([
    { key: 'shared', slots: { value: 'source' }, children: [] },
    { key: 'source_only', slots: { enabled: true }, children: [] },
  ])
);
const target = createRepositorySemanticState(
  content([
    { key: 'shared', slots: { value: 'target' }, children: [] },
    { key: 'target_only', slots: { enabled: true }, children: [] },
  ])
);

const decisions: MergeDecision = {
  conflictResolutions: { shared: 'source' },
  keepFromSource: ['source_only'],
  keepFromTarget: ['target_only'],
  keepRelationsFromSource: true,
  keepRelationsFromTarget: true,
};

describe('semantic merge MutationDriver adapter', () => {
  it('pins versioned three-way merge semantics and declares both merge inputs', () => {
    expect(SEMANTIC_MERGE_DRIVER_SPEC_DIGEST).toBe(
      'sha256:59b2d290de8e1862b7eb514215ba22c7ce05f818b2bae1388683e3006f696e42'
    );
    expect(SEMANTIC_MERGE_MUTATION_DRIVER_REF).toEqual({
      protocol: 't3x.dev/yops-semantic-merge',
      protocolVersion: '1',
      specDigest: SEMANTIC_MERGE_DRIVER_SPEC_DIGEST,
    });

    const created = createSemanticMergeEffect({ target, mergeBase, source, decisions });

    expect(created.effect.inputs).toEqual([
      { role: 'merge-base', object: describeProtocolObject(mergeBase) },
      { role: 'merge-source', object: describeProtocolObject(source) },
    ]);
    expect(decodeRepositorySemanticState(created.result)).toEqual(
      content([
        { key: 'shared', slots: { value: 'source' }, children: [] },
        { key: 'source_only', slots: { enabled: true }, children: [] },
        { key: 'target_only', slots: { enabled: true }, children: [] },
      ])
    );
  });

  it('pins project-aware replay while old Effects keep the original relation identity', () => {
    const edge = (to_project: string) => ({ from: 'a', to: 'b', type: 'depends', to_project });
    const state = (...projects: string[]) =>
      createRepositorySemanticState({
        trees: [{ key: 'a', slots: {}, children: [] }],
        relations: projects.map(edge),
      });
    const input = {
      source: state('x'),
      target: state('y'),
      mergeBase: state(),
      decisions: { ...decisions, conflictResolutions: {}, keepFromSource: [], keepFromTarget: [] },
    };
    const legacy = createSemanticMergeEffect(input, '1');
    const project = createSemanticMergeEffect(input, '2');
    const current = createSemanticMergeEffect(input);
    expect(legacy.content.relations).toEqual([edge('x')]);
    expect(current.content.relations).toEqual([edge('x'), edge('y')]);
    expect(project.content).toEqual(current.content);
    expect(current.effect.driver.protocolVersion).toBe('4');
    for (const merged of [legacy, project, current]) {
      expect(
        replay(
          input.target,
          definitionOf(merged.effect),
          new Map([
            ['merge-base', input.mergeBase],
            ['merge-source', input.source],
          ]),
          semanticMergeMutationDrivers
        )
      ).toEqual(merged.result);
    }
  });

  it('keeps an unrelated change when a conflict is settled, and replays saved merges as they were', () => {
    const plan = (x: string, y: string) =>
      createRepositorySemanticState({
        trees: [{ key: 'plan', slots: { x, y }, children: [] }],
        relations: [],
      });
    const input = {
      mergeBase: plan('1', 'old'),
      source: plan('2', 'old'),
      target: plan('3', 'new'),
      decisions: {
        ...decisions,
        conflictResolutions: { plan: 'source' as const },
        keepFromSource: [],
        keepFromTarget: [],
      },
    };
    const slots = (version?: '1' | '2') =>
      createSemanticMergeEffect(input, version).content.trees[0]?.slots;
    expect(slots()).toEqual({ x: '2', y: 'new' });
    expect(slots('1')).toEqual({ x: '2', y: 'old' });
    expect(slots('2')).toEqual({ x: '2', y: 'old' });
  });

  it('leaves out a change without a conflict, which merges before version 4 refuse', () => {
    const plan = (x: string) =>
      createRepositorySemanticState({
        trees: [{ key: 'plan', slots: { x }, children: [] }],
        relations: [],
      });
    const input = {
      mergeBase: plan('1'),
      source: plan('2'),
      target: plan('1'),
      decisions: {
        ...decisions,
        conflictResolutions: { plan: { edit: { key: 'plan', slots: { x: '1' }, children: [] } } },
        keepFromSource: [],
        keepFromTarget: [],
      },
    };
    expect(createSemanticMergeEffect(input).result).toEqual(input.target);
    expect(() => createSemanticMergeEffect(input, '3')).toThrow('do not match conflicts');
  });

  it('normalizes decision sets into one deterministic Effect identity', () => {
    const first = createSemanticMergeEffect({ target, mergeBase, source, decisions });
    const second = createSemanticMergeEffect({
      target,
      mergeBase,
      source,
      decisions: {
        ...decisions,
        keepFromSource: ['source_only', 'source_only'],
        keepFromTarget: ['target_only', 'target_only'],
      },
    });

    expect(digestProtocolObject(first.effect)).toBe(digestProtocolObject(second.effect));
    expect(second.effect.operations).toEqual(first.effect.operations);
  });

  it('rejects resolutions for paths outside the recomputed merge plan', () => {
    expect(() =>
      createSemanticMergeEffect({
        target,
        mergeBase,
        source,
        decisions: {
          ...decisions,
          conflictResolutions: { shared: 'source', injected: 'target' },
        },
      })
    ).toThrowError(expect.objectContaining({ code: 'UNSUPPORTED_SEMANTICS' }));
  });

  it('rejects replay when an attacker substitutes a different source State', () => {
    const created = createSemanticMergeEffect({ target, mergeBase, source, decisions });
    const substitutedSource = createRepositorySemanticState(
      content([{ key: 'shared', slots: { value: 'attacker' }, children: [] }])
    );

    expect(() =>
      replay(
        target,
        definitionOf(created.effect),
        new Map([
          ['merge-base', mergeBase],
          ['merge-source', substitutedSource],
        ]),
        semanticMergeMutationDrivers
      )
    ).toThrowError(expect.objectContaining({ code: 'INTEGRITY_CHAIN_INVALID' }));
  });
});
