import { createHash } from 'node:crypto';
import {
  canonicalizeProtocolValue,
  type Digest,
  describeProtocolObject,
  EFFECT_SCHEMA,
  type Effect,
  type EffectDefinition,
  IntegrityChainInvalidError,
  type MutationDriver,
  type MutationDriverRef,
  type MutationDriverRegistry,
  mutationDriverKey,
  type ProtocolValue,
  parseEffect,
  ReplayPreconditionFailedError,
  type ResolvedInputs,
  replay,
  SchemaInvalidError,
  STATE_SCHEMA,
  StaleBaseError,
  type State,
  type StateDescriptor,
  UnsupportedMediaTypeError,
  UnsupportedSemanticsError,
} from '@t3x-dev/transition';
import {
  applySteps,
  applyYOps,
  isStep,
  STEP_WORDS,
  type Step,
  spec,
  YOPS_ERRORS,
  type YOp,
  YOpSchema,
  type YOpsError,
  type YValue,
} from '@t3x-dev/yops';
import { createYOpsState, yopsStateCodec } from './stateCodec';
import { yopsStepsBetween, yopsStepsFromOperations } from './yopsSteps';

export const YOPS_DRIVER_PROTOCOL = 't3x.dev/yops' as const;
export const YOPS_DRIVER_PROTOCOL_VERSION = '1' as const;
const YOPS_SPEC_DIGEST_DOMAIN = 't3x-yops-driver-spec-v1' as const;

const YOPS_STEPS_SPEC_DIGEST_DOMAIN = 't3x-yops-driver-spec-v2' as const;

function specDigest(domain: string, value: unknown): Digest {
  const canonicalSpec = canonicalizeProtocolValue(yopsStateCodec.normalize(value) as ProtocolValue);
  const hex = createHash('sha256')
    .update(`${domain}\0`, 'utf8')
    .update(canonicalSpec, 'utf8')
    .digest('hex');
  return `sha256:${hex}`;
}

/** Pins the exact native YOps spec understood by adapter protocol version 1. */
export const YOPS_SPEC_DIGEST = specDigest(YOPS_SPEC_DIGEST_DOMAIN, spec);

/** Version 1, the 18 operations. It only reads Effects that were written before the five words. */
export const YOPS_MUTATION_DRIVER_REF: Readonly<MutationDriverRef> = Object.freeze({
  protocol: YOPS_DRIVER_PROTOCOL,
  protocolVersion: YOPS_DRIVER_PROTOCOL_VERSION,
  specDigest: YOPS_SPEC_DIGEST,
});

/**
 * Pins the five words and their fields. The prose of the contract is left out, so that a clearer
 * sentence never makes a saved Effect unreadable. A change of behavior needs a new version.
 */
export const YOPS_STEPS_SPEC_DIGEST = specDigest(YOPS_STEPS_SPEC_DIGEST_DOMAIN, STEP_WORDS);

/** Version 2, the five words. Every new Effect is written with it. */
export const YOPS_STEPS_MUTATION_DRIVER_REF: Readonly<MutationDriverRef> = Object.freeze({
  protocol: YOPS_DRIVER_PROTOCOL,
  protocolVersion: '2',
  specDigest: YOPS_STEPS_SPEC_DIGEST,
});

export class YOpsExecutionError extends Error {
  readonly code = 'YOPS_EXECUTION_FAILED' as const;
  readonly yopsError: YOpsError;

  constructor(error: YOpsError) {
    super(`YOps ${error.code} at operation ${error.op_index}: ${error.message}`);
    this.name = 'YOpsExecutionError';
    this.yopsError = { ...error };
  }
}

class YOpsReplayPreconditionFailedError extends ReplayPreconditionFailedError {
  readonly yopsError: YOpsError;

  constructor(error: YOpsError) {
    const yopsError = { ...error };
    super(`YOps precondition failed at operation ${error.op_index}: ${error.message}`, {
      cause: yopsError,
    });
    this.name = 'YOpsReplayPreconditionFailedError';
    this.yopsError = yopsError;
  }
}

export class YOpsPreconditionFailedError extends StaleBaseError {
  readonly yopsError: YOpsError;

  constructor(error: YOpsReplayPreconditionFailedError) {
    super(error.message, { cause: error });
    this.name = 'YOpsPreconditionFailedError';
    this.yopsError = { ...error.yopsError };
  }
}

function assertYOpsState(state: State): void {
  if (
    state.codec.mediaType !== yopsStateCodec.mediaType ||
    state.codec.version !== yopsStateCodec.version
  ) {
    throw new UnsupportedMediaTypeError(
      `YOps requires State codec ${yopsStateCodec.mediaType}@${yopsStateCodec.version}`
    );
  }
}

function assertNoInputs(definition: EffectDefinition, inputs: ResolvedInputs): void {
  if (definition.inputs.length !== 0 || inputs.size !== 0) {
    throw new UnsupportedSemanticsError('YOps does not define named input semantics');
  }
}

/** A merge names the States that were put together. The steps never read them. */
function assertMergedStates(inputs: ResolvedInputs): void {
  for (const [role, object] of inputs)
    if (!role.startsWith('merge-') || object.schema !== STATE_SCHEMA)
      throw new UnsupportedSemanticsError(`The five words do not use the input "${role}"`);
}

function parseOperation(operation: ProtocolValue, index: number): YOp {
  if (
    typeof operation === 'object' &&
    operation !== null &&
    !Array.isArray(operation) &&
    Reflect.ownKeys(operation).includes('source')
  ) {
    throw new SchemaInvalidError(
      'YOps Effect operations cannot carry source metadata; provenance belongs to Statements',
      `$.operations[${index}].source`
    );
  }

  const parsed = YOpSchema.safeParse(operation);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new SchemaInvalidError(
      `Invalid YOps operation: ${issue?.message ?? 'unknown validation error'}`,
      `$.operations[${index}]`
    );
  }
  return parsed.data as YOp;
}

export const yopsMutationDriver: MutationDriver = Object.freeze({
  ...YOPS_MUTATION_DRIVER_REF,
  execute(base: State, definition: EffectDefinition, inputs: ResolvedInputs): State {
    assertYOpsState(base);
    assertNoInputs(definition, inputs);
    const operations = definition.operations.map(parseOperation);
    const result = applyYOps(yopsStateCodec.decode(base.value) as YValue, operations);
    if (!result.ok) {
      if (result.error === undefined) {
        throw new IntegrityChainInvalidError('YOps failed without its required native error');
      }
      if (result.error.code === YOPS_ERRORS.ASSERTION_FAILED) {
        throw new YOpsReplayPreconditionFailedError(result.error);
      }
      throw new YOpsExecutionError(result.error);
    }
    return createYOpsState(result.doc);
  },
});

export const yopsStepsMutationDriver: MutationDriver = Object.freeze({
  ...YOPS_STEPS_MUTATION_DRIVER_REF,
  execute(base: State, definition: EffectDefinition, inputs: ResolvedInputs): State {
    assertYOpsState(base);
    assertMergedStates(inputs);
    const done = applySteps(yopsStateCodec.decode(base.value), definition.operations);
    if (done.ok) return createYOpsState(done.document);
    const { code, message, step } = done.error;
    const error = { code, message, op_index: step ?? 0 };
    if (code === 'WAS_DIFFERENT') throw new YOpsReplayPreconditionFailedError(error);
    throw new YOpsExecutionError(error);
  },
});

export const yopsMutationDrivers: MutationDriverRegistry = new Map([
  [mutationDriverKey(YOPS_MUTATION_DRIVER_REF), yopsMutationDriver],
  [mutationDriverKey(YOPS_STEPS_MUTATION_DRIVER_REF), yopsStepsMutationDriver],
]);

export interface CreateYOpsEffectInput {
  base: State;
  operations: readonly ProtocolValue[];
  /** For a merge: the version that both sides started from, and the version that is merged in. */
  merged?: { base: State; source: State };
  /** Optional optimistic concurrency check against the caller's observed Base. */
  expectedBase?: StateDescriptor;
}

export interface CreatedYOpsEffect {
  effect: Effect;
  result: State;
}

export interface CreateYOpsReplacementEffectInput
  extends Omit<CreateYOpsEffectInput, 'operations'> {
  target: State;
}

function descriptorsEqual(left: StateDescriptor, right: StateDescriptor): boolean {
  return left.kind === right.kind && left.schema === right.schema && left.digest === right.digest;
}

/**
 * Build one claimed Effect from deterministic replay. It holds only the five words, whichever
 * operations the caller used. Repository-head policy
 * remains outside this adapter; expectedBase is a local compare-and-swap guard.
 */
export function createYOpsEffect(input: CreateYOpsEffectInput): CreatedYOpsEffect {
  const baseDescriptor = describeProtocolObject(input.base);
  if (input.expectedBase !== undefined && !descriptorsEqual(baseDescriptor, input.expectedBase)) {
    throw new StaleBaseError(
      `Actual Base ${baseDescriptor.digest} does not match expected ${input.expectedBase.digest}`
    );
  }
  assertYOpsState(input.base);

  const callerOperations = JSON.parse(
    canonicalizeProtocolValue(input.operations as ProtocolValue)
  ) as ProtocolValue[];
  const written = yopsStepsFromOperations(
    yopsStateCodec.decode(input.base.value) as YValue,
    callerOperations.map((operation, index) =>
      isStep(operation) ? operation : parseOperation(operation, index)
    )
  );
  if (!written.ok) {
    const error = { code: written.code, message: written.message, op_index: written.index };
    if (written.code === YOPS_ERRORS.ASSERTION_FAILED || written.code === 'WAS_DIFFERENT') {
      throw new YOpsPreconditionFailedError(new YOpsReplayPreconditionFailedError(error));
    }
    throw new YOpsExecutionError(error);
  }
  return effectOfSteps(input.base, baseDescriptor, written.steps, input.merged);
}

function effectOfSteps(
  base: State,
  baseDescriptor: StateDescriptor,
  steps: Step[],
  merged?: CreateYOpsEffectInput['merged']
) {
  const states: ResolvedInputs = new Map(
    merged && [
      ['merge-base', merged.base],
      ['merge-source', merged.source],
    ]
  );
  const definition: EffectDefinition = {
    driver: { ...YOPS_STEPS_MUTATION_DRIVER_REF },
    operations: JSON.parse(canonicalizeProtocolValue(steps as unknown as ProtocolValue)),
    inputs: [...states].map(([role, object]) => ({ role, object: describeProtocolObject(object) })),
  };
  const result = replay(base, definition, states, yopsMutationDrivers);
  const effect = parseEffect({
    schema: EFFECT_SCHEMA,
    ...definition,
    base: baseDescriptor,
    result: describeProtocolObject(result),
  });
  return { effect, result };
}

/** The Effect between two exact States, for callers that hold the target and no list of edits. */
export function createYOpsReplacementEffect(
  input: CreateYOpsReplacementEffectInput
): CreatedYOpsEffect {
  assertYOpsState(input.target);
  const created = createYOpsEffect({
    base: input.base,
    operations: yopsStepsBetween(
      yopsStateCodec.decode(input.base.value) as YValue,
      yopsStateCodec.decode(input.target.value) as YValue
    ) as unknown as ProtocolValue[],
    ...(input.expectedBase === undefined ? {} : { expectedBase: input.expectedBase }),
    ...(input.merged === undefined ? {} : { merged: input.merged }),
  });
  if (
    describeProtocolObject(created.result).digest !== describeProtocolObject(input.target).digest
  ) {
    throw new IntegrityChainInvalidError(
      'YOps replacement did not replay to the exact target State'
    );
  }
  return created;
}
