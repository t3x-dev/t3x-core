import {
  definitionOf,
  describeProtocolObject,
  digestProtocolObject,
  type Effect,
  InMemoryObjectResolver,
  type ProposalStatement,
  ReplayPreconditionFailedError,
  replay,
  type State,
  verifyEffect,
} from '@t3x-dev/transition';
import { describe, expect, it } from 'vitest';
import { createYOpsState } from '../stateCodec';
import {
  createYOpsEffect,
  createYOpsReplacementEffect,
  YOPS_MUTATION_DRIVER_REF,
  YOPS_SPEC_DIGEST,
  YOPS_STEPS_MUTATION_DRIVER_REF,
  YOPS_STEPS_SPEC_DIGEST,
  YOpsExecutionError,
  YOpsPreconditionFailedError,
  yopsMutationDriver,
  yopsMutationDrivers,
} from '../yopsDriver';

const setCountToOne = { set: { path: 'count', value: 1 } };
const setCountToTwo = { set: { path: 'count', value: 2 } };

describe('YOps MutationDriver adapter', () => {
  it('replays adding a root object after earlier edits changed nested field insertion order', () => {
    const base = createYOpsState({
      content: {
        trees: [{ key: 'prd', slots: { title: 'Draft' }, children: [] }],
        relations: [],
      },
    });
    const created = createYOpsEffect({
      base,
      operations: [
        { set: { path: 'content/trees/[key=prd]/slots/audience', value: 'Team' } },
        {
          append: {
            path: 'content/trees',
            value: { key: 'new-root', slots: {}, children: [] },
          },
        },
      ],
    });
    expect(created.result.value).toEqual({
      content: {
        trees: [
          { key: 'prd', slots: { title: 'Draft', audience: 'Team' }, children: [] },
          { key: 'new-root', slots: {}, children: [] },
        ],
        relations: [],
      },
    });
    // Stored Effects are canonicalized; replay must survive that round trip.
    const stored = JSON.parse(JSON.stringify(created.effect)) as Effect;
    expect(
      replay(
        base,
        { driver: stored.driver, operations: stored.operations, inputs: stored.inputs },
        new Map(),
        yopsMutationDrivers
      )
    ).toEqual(created.result);
  });

  it('pins its versioned native semantics and keeps the ref immutable', () => {
    expect(YOPS_SPEC_DIGEST).toBe(
      'sha256:2856688a25ab990f37019d10c0119a9967a0fb5f469c177d5f3e59ff1e508f37'
    );
    expect(YOPS_MUTATION_DRIVER_REF).toEqual({
      protocol: 't3x.dev/yops',
      protocolVersion: '1',
      specDigest: YOPS_SPEC_DIGEST,
    });
    expect(Object.isFrozen(YOPS_MUTATION_DRIVER_REF)).toBe(true);
    // Saved commits name this digest. A change of the words needs a new version, not a new digest.
    expect(YOPS_STEPS_SPEC_DIGEST).toBe(
      'sha256:4b2abe18612610795c72641bdc8d97d612c0acd27208d58c73f111243ccc3e1d'
    );
    expect(YOPS_STEPS_MUTATION_DRIVER_REF).toEqual({
      protocol: 't3x.dev/yops',
      protocolVersion: '2',
      specDigest: YOPS_STEPS_SPEC_DIGEST,
    });
  });

  it('produces the same Effect identity from the same Base and ordered operations', () => {
    const base = createYOpsState({ count: 0, label: 'temperature € 😀', epsilon: 5e-324 });
    const callerOperations = [structuredClone(setCountToOne)];
    const first = createYOpsEffect({ base, operations: callerOperations });
    const second = createYOpsEffect({ base, operations: [setCountToOne] });

    callerOperations[0]!.set.value = 999;

    expect(first).toEqual(second);
    expect(digestProtocolObject(first.effect)).toBe(digestProtocolObject(second.effect));
    expect(first.result.value).toEqual({ count: 1, label: 'temperature € 😀', epsilon: 5e-324 });
  });

  it('preserves operation order in both Effect identity and replay result', () => {
    const base = createYOpsState({ count: 0 });
    const oneThenTwo = createYOpsEffect({
      base,
      operations: [setCountToOne, setCountToTwo],
    });
    const twoThenOne = createYOpsEffect({
      base,
      operations: [setCountToTwo, setCountToOne],
    });

    expect(oneThenTwo.result.value).toEqual({ count: 2 });
    expect(twoThenOne.result.value).toEqual({ count: 1 });
    expect(digestProtocolObject(oneThenTwo.effect)).not.toBe(
      digestProtocolObject(twoThenOne.effect)
    );
  });

  it('writes new Effects in the five words while replay keeps version 1', () => {
    const base = createYOpsState({ service: { ports: [2, 1, 1], meta: { owner: 'ops' } } });
    const created = createYOpsEffect({
      base,
      operations: [
        { sort: { path: 'service/ports' } },
        { unique: { path: 'service/ports' } },
        { populate: { path: 'service/meta', values: { tier: 'prod' } } },
      ],
    });

    expect(created.result.value).toEqual({
      service: { ports: [1, 2], meta: { owner: 'ops', tier: 'prod' } },
    });
    expect(created.effect.driver).toEqual(YOPS_STEPS_MUTATION_DRIVER_REF);
    expect(created.effect.operations).toEqual([
      { set: '/service/ports/0', to: 1, was: 2 },
      { set: '/service/ports/2', to: 2, was: 1 },
      { remove: '/service/ports/1' },
      { add: 'prod', in: '/service/meta', name: 'tier' },
    ]);
    expect(
      replay(
        base,
        {
          driver: { ...YOPS_MUTATION_DRIVER_REF },
          operations: [{ sort: { path: 'service/ports' } }],
          inputs: [],
        },
        new Map(),
        yopsMutationDrivers
      ).value
    ).toEqual({ service: { ports: [1, 1, 2], meta: { owner: 'ops' } } });
  });

  it('builds an exact base-sensitive replacement from two YOps States', () => {
    const base = createYOpsState({ keep: { enabled: true }, remove: 1, update: 'before' });
    const target = createYOpsState({ add: 2, keep: { enabled: true }, update: 'after' });

    const created = createYOpsReplacementEffect({
      base,
      target,
      expectedBase: describeProtocolObject(base),
    });

    expect(created.result).toEqual(target);
    expect(created.effect.operations).toEqual([
      { remove: '/remove' },
      { set: '/update', to: 'after', was: 'before' },
      { add: 2, in: '', name: 'add' },
    ]);
  });

  it('writes a merge as the steps from its first parent, and names what was merged', () => {
    const [start, main, branch, both] = [
      { trip: { budget: 1, days: ['Mon'] } },
      { trip: { budget: 2, days: ['Mon'] } },
      { trip: { budget: 1, days: ['Mon', 'Tue'] } },
      { trip: { budget: 2, days: ['Mon', 'Tue'] } },
    ].map((value) => createYOpsState(value));
    const merged = { base: start!, source: branch! };
    const { effect, result } = createYOpsReplacementEffect({ base: main!, target: both!, merged });
    expect(result).toEqual(both);
    expect(effect.operations).toEqual([{ add: 'Tue', in: '/trip/days' }]);
    expect(effect.inputs).toEqual([
      { role: 'merge-base', object: describeProtocolObject(start!) },
      { role: 'merge-source', object: describeProtocolObject(branch!) },
    ]);
    // Main can also stay as it is, when a person leaves every change out.
    const kept = createYOpsReplacementEffect({ base: main!, target: main!, merged });
    expect(kept.effect.operations).toEqual([]);
    expect(kept.result).toEqual(main);
    expect(() =>
      replay(
        main!,
        {
          ...definitionOf(effect),
          inputs: [{ role: 'other', object: describeProtocolObject(start!) }],
        },
        new Map([['other', start!]]),
        yopsMutationDrivers
      )
    ).toThrow('do not use the input "other"');
  });

  it('can replace a name that the paths of version 1 could not write', () => {
    const target = createYOpsState({ 'a/root': true });
    const created = createYOpsReplacementEffect({ base: createYOpsState({}), target });
    expect(created.result).toEqual(target);
    expect(created.effect.operations).toEqual([{ add: true, in: '', name: 'a/root' }]);
  });

  it('names the entries of stored trees by their key', () => {
    const tree = (title: string) => ({
      content: { trees: [{ key: 'prd', slots: { title }, children: [] }], relations: [] },
    });
    const created = createYOpsReplacementEffect({
      base: createYOpsState(tree('Draft')),
      target: createYOpsState(tree('Final')),
    });
    expect(created.effect.operations).toEqual([
      { set: '/content/trees/[key=prd]/slots/title', to: 'Final', was: 'Draft' },
    ]);
  });

  it('keeps a "was" that no longer fits as a precondition', () => {
    const base = createYOpsState({ count: 1 });
    const operations = [{ set: '/count', to: 3, was: 2 }];
    expect(() => createYOpsEffect({ base, operations })).toThrowError(
      expect.objectContaining({
        code: 'STALE_BASE',
        yopsError: expect.objectContaining({ code: 'WAS_DIFFERENT', op_index: 0 }),
      })
    );
    expect(() =>
      replay(
        base,
        { driver: { ...YOPS_STEPS_MUTATION_DRIVER_REF }, operations, inputs: [] },
        new Map(),
        yopsMutationDrivers
      )
    ).toThrowError(ReplayPreconditionFailedError);
  });

  it('never reads an old operation as one of the five words, or the other way round', () => {
    const base = createYOpsState({ count: 0 });
    const run = (driver: typeof YOPS_MUTATION_DRIVER_REF, operation: object) => () =>
      replay(
        base,
        { driver: { ...driver }, operations: [operation as never], inputs: [] },
        new Map(),
        yopsMutationDrivers
      );
    expect(run(YOPS_STEPS_MUTATION_DRIVER_REF, setCountToOne)).toThrowError(YOpsExecutionError);
    expect(run(YOPS_MUTATION_DRIVER_REF, { set: '/count', to: 1 })).toThrowError(
      expect.objectContaining({ code: 'SCHEMA_INVALID' })
    );
  });

  it('maps explicit YOps assertions and expected Base checks to STALE_BASE', () => {
    const base = createYOpsState({ version: 1 });
    expect(() =>
      createYOpsEffect({
        base,
        operations: [{ assert: { path: 'version', equals: 2 } }],
      })
    ).toThrowError(
      expect.objectContaining({
        code: 'STALE_BASE',
        yopsError: expect.objectContaining({ code: 'ASSERTION_FAILED', op_index: 0 }),
        cause: expect.objectContaining({
          code: 'REPLAY_PRECONDITION_FAILED',
          cause: expect.objectContaining({ code: 'ASSERTION_FAILED', op_index: 0 }),
        }),
      })
    );

    expect(() =>
      createYOpsEffect({
        base,
        expectedBase: describeProtocolObject(createYOpsState({ version: 0 })),
        operations: [],
      })
    ).toThrowError(expect.objectContaining({ code: 'STALE_BASE' }));
  });

  it('keeps YOps assertion failures neutral during direct replay', () => {
    const base = createYOpsState({ version: 1 });

    expect(() =>
      replay(
        base,
        {
          driver: { ...YOPS_MUTATION_DRIVER_REF },
          operations: [{ assert: { path: 'version', equals: 2 } }],
          inputs: [],
        },
        new Map(),
        yopsMutationDrivers
      )
    ).toThrowError(ReplayPreconditionFailedError);
  });

  it('keeps execution atomic and exposes the exact native failure, not a partial State', () => {
    const base = createYOpsState({ count: 0 });
    const before = structuredClone(base);

    expect(() =>
      createYOpsEffect({
        base,
        operations: [setCountToOne, { populate: { path: 'missing', values: { leaked: true } } }],
      })
    ).toThrowError(
      expect.objectContaining({
        code: 'YOPS_EXECUTION_FAILED',
        yopsError: {
          code: 'PATH_NOT_FOUND',
          message: 'Path "missing" does not exist',
          op_index: 1,
        },
      })
    );
    expect(base).toEqual(before);

    try {
      createYOpsEffect({
        base,
        operations: [setCountToOne, { populate: { path: 'missing', values: { leaked: true } } }],
      });
    } catch (error) {
      expect(error).toBeInstanceOf(YOpsExecutionError);
      expect(error).not.toHaveProperty('result');
      expect(error).not.toHaveProperty('doc');
    }
  });

  it('rejects provenance metadata, named inputs, and non-YOps State codecs at the seam', () => {
    const base = createYOpsState({ count: 0 });
    expect(() =>
      createYOpsEffect({
        base,
        operations: [
          {
            ...setCountToOne,
            source: { type: 'human', author: 'alice' },
          },
        ],
      })
    ).toThrowError(expect.objectContaining({ code: 'SCHEMA_INVALID' }));

    const input = createYOpsState({ imported: true });
    expect(() =>
      replay(
        base,
        {
          driver: { ...YOPS_MUTATION_DRIVER_REF },
          operations: [],
          inputs: [{ role: 'merge', object: describeProtocolObject(input) }],
        },
        new Map([['merge', input]]),
        yopsMutationDrivers
      )
    ).toThrowError(expect.objectContaining({ code: 'UNSUPPORTED_SEMANTICS' }));

    const wrongCodec: State = {
      schema: 't3x/state/v1',
      codec: { mediaType: 'application/json', version: '1' },
      value: { count: 0 },
    };
    expect(() =>
      yopsMutationDriver.execute(
        wrongCodec,
        { driver: { ...YOPS_MUTATION_DRIVER_REF }, operations: [], inputs: [] },
        new Map()
      )
    ).toThrowError(expect.objectContaining({ code: 'UNSUPPORTED_MEDIA_TYPE' }));
  });

  it('verifies the Effect offline and distinguishes false claims, missing drivers, and objects', async () => {
    const base = createYOpsState({ count: 0 });
    const { effect, result } = createYOpsEffect({ base, operations: [setCountToOne] });
    const resolver = new InMemoryObjectResolver([base]);

    await expect(
      verifyEffect(effect, { resolver, drivers: yopsMutationDrivers })
    ).resolves.toMatchObject({ result });

    const falseEffect: Effect = {
      ...effect,
      result: describeProtocolObject(createYOpsState({ count: 999 })),
    };
    await expect(
      verifyEffect(falseEffect, { resolver, drivers: yopsMutationDrivers })
    ).rejects.toMatchObject({ code: 'EFFECT_CLAIM_FALSE' });

    const unmetPrecondition: Effect = {
      ...effect,
      operations: [{ set: '/count', to: 1, was: 999 }],
      result: describeProtocolObject(base),
    };
    await expect(
      verifyEffect(unmetPrecondition, { resolver, drivers: yopsMutationDrivers })
    ).rejects.toMatchObject({
      code: 'EFFECT_CLAIM_FALSE',
      cause: {
        code: 'REPLAY_PRECONDITION_FAILED',
        cause: { code: 'WAS_DIFFERENT', op_index: 0 },
      },
    });
    await expect(verifyEffect(effect, { resolver, drivers: new Map() })).rejects.toMatchObject({
      code: 'UNSUPPORTED_SEMANTICS',
    });
    await expect(
      verifyEffect(effect, {
        resolver: new InMemoryObjectResolver(),
        drivers: yopsMutationDrivers,
      })
    ).rejects.toMatchObject({ code: 'OBJECT_NOT_FOUND' });
  });

  it('keeps human and agent provenance in Proposal Statements, outside Effect identity', () => {
    const { effect } = createYOpsEffect({
      base: createYOpsState({ enabled: false }),
      operations: [{ set: { path: 'enabled', value: true } }],
    });
    const subject = describeProtocolObject(effect);
    const proposal = (kind: 'human' | 'agent', id: string): ProposalStatement => ({
      schema: 't3x/statement/v1',
      subjects: [subject],
      actor: { kind, id },
      predicateType: 't3x.proposal/v1',
      predicate: {
        intent: { mode: 'authored', value: 'Enable the device', evidence: [] },
        rationale: { mode: 'unspecified' },
      },
    });

    const human = proposal('human', 'user:alice');
    const agent = proposal('agent', 'agent:maintenance');
    expect(human.subjects).toEqual([subject]);
    expect(agent.subjects).toEqual([subject]);
    expect(digestProtocolObject(human)).not.toBe(digestProtocolObject(agent));
    expect(describeProtocolObject(effect)).toEqual(subject);
    expect(effect.operations[0]).not.toHaveProperty('source');
  });

  it('retains the native assertion failure on the typed STALE_BASE error', () => {
    expect.assertions(2);
    const base = createYOpsState({ version: 1 });
    try {
      createYOpsEffect({
        base,
        operations: [{ assert: { path: 'version', equals: 2 } }],
      });
    } catch (error) {
      expect(error).toBeInstanceOf(YOpsPreconditionFailedError);
      expect(error).toMatchObject({
        code: 'STALE_BASE',
        yopsError: { code: 'ASSERTION_FAILED', op_index: 0 },
        cause: {
          code: 'REPLAY_PRECONDITION_FAILED',
          cause: { code: 'ASSERTION_FAILED', op_index: 0 },
        },
      });
    }
  });
});
