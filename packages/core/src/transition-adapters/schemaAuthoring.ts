import { normalizeYSchemaObject, sha256CompositionValue, type YSchema } from '@t3x-dev/yschema';
import {
  applyNativeYOps,
  isYOpsStep,
  type NativeYOp,
  NativeYOpSchema,
  type NativeYValue,
  parseNativeYOpsPath,
  yopsStepPaths,
} from './yopsAuthoring';

export type SchemaAuthoringDigest = `sha256:${string}`;
function hasOwn(value: object, key: PropertyKey): boolean {
  // biome-ignore lint/suspicious/noPrototypeBuiltins: core targets ES2021 without Object.hasOwn.
  return Object.prototype.hasOwnProperty.call(value, key);
}
const EDITABLE_ROOTS = new Set(['nodes', 'relationTypes', 'rules']);

export type WorkspaceSchemaYOpsErrorCode =
  | 'INVALID_COMMAND'
  | 'PATH_OUT_OF_BOUNDS'
  | 'INVALID_OPERATION'
  | 'APPLY_FAILED'
  | 'INVALID_RESULT';

export class WorkspaceSchemaYOpsError extends Error {
  readonly code: WorkspaceSchemaYOpsErrorCode;
  readonly operationIndex?: number;

  constructor(code: WorkspaceSchemaYOpsErrorCode, message: string, operationIndex?: number) {
    super(message);
    this.name = 'WorkspaceSchemaYOpsError';
    this.code = code;
    this.operationIndex = operationIndex;
  }
}

export interface AppliedWorkspaceSchemaYOps {
  readonly schema: YSchema;
  readonly schemaHash: SchemaAuthoringDigest;
  readonly operations: readonly NativeYOp[];
}

/** Keep YSchema hashing behind Core's one-way adapter boundary. */
export async function hashWorkspaceSchemaDefinition(
  schema: unknown
): Promise<SchemaAuthoringDigest> {
  return (await sha256CompositionValue(schema)) as SchemaAuthoringDigest;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function commandError(message: string): never {
  throw new WorkspaceSchemaYOpsError('INVALID_COMMAND', message);
}

function assertThenSet(path: string, before: NativeYValue | undefined, after: NativeYValue) {
  return [
    before === undefined
      ? ({ assert: { path, exists: false } } as const)
      : ({ assert: { path, equals: clone(before) } } as const),
    { set: { path, value: clone(after) } } as const,
  ] satisfies NativeYOp[];
}

function assertThenUnset(path: string, before: NativeYValue) {
  return [
    { assert: { path, equals: clone(before) } } as const,
    { unset: { path } } as const,
  ] satisfies NativeYOp[];
}

function asYValue(value: unknown): NativeYValue {
  return clone(value) as NativeYValue;
}

function operationPaths(operation: NativeYOp): string[] {
  if (isYOpsStep(operation)) return yopsStepPaths(operation);
  if ('move' in operation) return [operation.move.from, operation.move.to];
  if ('clone' in operation) return [operation.clone.from, operation.clone.to];
  if ('define' in operation) return [operation.define.path];
  if ('drop' in operation) return [operation.drop.path];
  if ('rename' in operation) return [operation.rename.path];
  if ('set' in operation) return [operation.set.path];
  if ('unset' in operation) return [operation.unset.path];
  if ('populate' in operation) return [operation.populate.path];
  if ('append' in operation) return [operation.append.path];
  if ('nest' in operation) return [operation.nest.path];
  if ('split' in operation) return [operation.split.path];
  if ('fold' in operation) return [operation.fold.path];
  if ('merge' in operation) return [operation.merge.path];
  if ('sort' in operation) return [operation.sort.path];
  if ('unique' in operation) return [operation.unique.path];
  if ('pick' in operation) return [operation.pick.path];
  if ('omit' in operation) return [operation.omit.path];
  return [operation.assert.path];
}

function validateOperations(operations: readonly NativeYOp[]): NativeYOp[] {
  return operations.map((operation, index) => {
    const parsed = NativeYOpSchema.safeParse(operation);
    if (!parsed.success) {
      throw new WorkspaceSchemaYOpsError(
        'INVALID_OPERATION',
        `Schema YOps operation ${index} is invalid: ${parsed.error.issues[0]?.message ?? 'invalid operation'}`,
        index
      );
    }
    if (hasOwn(operation, 'source')) {
      throw new WorkspaceSchemaYOpsError(
        'INVALID_OPERATION',
        'Schema YOps provenance must be bound by the server',
        index
      );
    }
    for (const path of operationPaths(operation)) {
      const [root] = parseNativeYOpsPath(path);
      if (!root || root.type !== 'key' || !EDITABLE_ROOTS.has(root.value)) {
        throw new WorkspaceSchemaYOpsError(
          'PATH_OUT_OF_BOUNDS',
          `Schema YOps path "${path}" is outside nodes, relationTypes, and rules`,
          index
        );
      }
    }
    return clone(parsed.data) as NativeYOp;
  });
}

/** Apply native YOps only inside the editable Schema surface, then normalize the complete result. */
export async function applyWorkspaceSchemaYOps(
  baseInput: unknown,
  operationsInput: readonly NativeYOp[]
): Promise<AppliedWorkspaceSchemaYOps> {
  const base = normalizeYSchemaObject(clone(baseInput));
  const operations = validateOperations(operationsInput);
  const applied = applyNativeYOps(asYValue(base), operations);
  if (!applied.ok) {
    throw new WorkspaceSchemaYOpsError(
      'APPLY_FAILED',
      applied.error?.message ?? 'Schema YOps apply failed',
      applied.error?.op_index
    );
  }

  let schema: YSchema;
  try {
    schema = normalizeYSchemaObject(applied.doc);
  } catch (error) {
    throw new WorkspaceSchemaYOpsError(
      'INVALID_RESULT',
      error instanceof Error ? error.message : 'Schema normalization failed'
    );
  }
  return {
    schema,
    schemaHash: await hashWorkspaceSchemaDefinition(schema),
    operations,
  };
}

/** Compile a full editor result to a guarded Effect, preserving all non-editable Base metadata. */
export async function compileWorkspaceSchemaDefinition(baseInput: unknown, desiredInput: unknown) {
  const base = normalizeYSchemaObject(clone(baseInput));
  let desired: YSchema;
  try {
    desired = normalizeYSchemaObject(clone(desiredInput));
  } catch (error) {
    throw new WorkspaceSchemaYOpsError(
      'INVALID_RESULT',
      error instanceof Error ? error.message : 'Invalid Schema definition.'
    );
  }
  const metadata = (schema: YSchema) =>
    Object.fromEntries(Object.entries(schema).filter(([key]) => !EDITABLE_ROOTS.has(key)));
  if (JSON.stringify(metadata(base)) !== JSON.stringify(metadata(desired)))
    commandError('Schema metadata and root constraints must match the immutable Base.');
  const operations: NativeYOp[] = [];
  for (const key of EDITABLE_ROOTS) {
    const before = (base as unknown as Record<string, NativeYValue>)[key];
    const after = (desired as unknown as Record<string, NativeYValue>)[key];
    if (after === undefined) {
      if (before !== undefined) operations.push(...assertThenUnset(key, before));
    } else operations.push(...assertThenSet(key, before, after));
  }
  return applyWorkspaceSchemaYOps(base, operations);
}
