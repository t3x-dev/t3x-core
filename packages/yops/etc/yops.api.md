# API Snapshot: @t3x-dev/yops

This file is generated from `dist/index.d.ts`. Run `pnpm api-extract -r --local` to update it.

```ts
import { z } from 'zod';

interface FieldSpec {
    type: string;
    required: boolean;
    status: StabilityStatus;
    description: string;
    enum?: string[];
    default?: unknown;
    item_type?: string;
    deprecated_in?: string;
    replacement_field?: string;
}
interface TestCase {
    name: string;
    input: unknown;
    ops: unknown[];
    output?: unknown;
    error?: string;
}
/**
 * Naming the field(s) on an op that carry YOps paths.
 *
 *   - `primary`     — single-path ops (e.g. `define.path`, `set.path`).
 *   - `source`      — read-from path on two-path ops (`move.from`, `clone.from`).
 *                     Source paths must already exist at apply time.
 *   - `destination` — write-to path on two-path ops (`move.to`, `clone.to`).
 *                     Destination paths must NOT exist at apply time.
 *
 * Tools that walk an op list (e.g. the extractor compiler's
 * ancestor-define injector) use this metadata instead of pattern-matching
 * each op shape directly. A 19th op only needs to declare its
 * `path_fields` for that tooling to handle it.
 */
interface PathFields {
    primary?: string;
    source?: string;
    destination?: string;
}
interface OpSpec {
    name: string;
    category: string;
    status: StabilityStatus;
    description: string;
    path_fields: PathFields;
    fields: Record<string, FieldSpec>;
    errors: string[];
    rules: string[];
    tests: TestCase[];
}
interface YOpsSpec {
    name: string;
    version: string;
    description: string;
    operations: Record<string, OpSpec>;
    errors: Record<string, {
        description: string;
    }>;
    execution: {
        order: string;
        on_error: string;
        immutable_input: boolean;
        idempotent_ops: string[];
        strict_ops: string[];
        readonly_ops: string[];
    };
}
type StabilityStatus = (typeof STABILITY_STATUSES)[number];
declare const STABILITY_STATUSES: readonly ["frozen", "evolving", "experimental"];
declare function parseSpec(yamlStr: string): YOpsSpec;

/**
 * @yops-dev/core — Type Definitions
 *
 * YValue: JSON-compatible YAML value in the YOPS Document Model
 * YOp: discriminated union of all 18 operations
 * YOpsResult/YOpsError: execution result types
 */
type YValue = string | number | boolean | null | YValue[] | {
    [key: string]: YValue;
};
type YDocument = YValue;
interface DefineOp {
    path: string;
}
interface DropOp {
    path: string;
}
interface RenameOp {
    path: string;
    to: string;
}
interface SetOp {
    path: string;
    value: YValue;
}
interface UnsetOp {
    path: string;
}
interface PopulateOp {
    path: string;
    values: {
        [key: string]: YValue;
    };
}
interface AppendOp {
    path: string;
    value: YValue;
}
interface MoveOp {
    from: string;
    to: string;
}
interface CloneOp {
    from: string;
    to: string;
}
interface NestOp {
    path: string;
    keys: string[];
    under: string;
}
interface SplitOp {
    path: string;
    into: {
        [group: string]: string[];
    };
}
interface FoldOp {
    path: string;
}
interface MergeOp {
    path: string;
    keys: string[];
    into: string;
}
interface SortOp {
    path: string;
    by?: string;
    order?: 'asc' | 'desc';
}
interface UniqueOp {
    path: string;
    by?: string;
}
interface PickOp {
    path: string;
    keys: string[];
}
interface OmitOp {
    path: string;
    keys: string[];
}
interface AssertOp {
    path: string;
    equals?: YValue;
    exists?: boolean;
    type?: 'mapping' | 'sequence' | 'scalar';
}
type YOp = {
    define: DefineOp;
} | {
    drop: DropOp;
} | {
    rename: RenameOp;
} | {
    set: SetOp;
} | {
    unset: UnsetOp;
} | {
    populate: PopulateOp;
} | {
    append: AppendOp;
} | {
    move: MoveOp;
} | {
    clone: CloneOp;
} | {
    nest: NestOp;
} | {
    split: SplitOp;
} | {
    fold: FoldOp;
} | {
    merge: MergeOp;
} | {
    sort: SortOp;
} | {
    unique: UniqueOp;
} | {
    pick: PickOp;
} | {
    omit: OmitOp;
} | {
    assert: AssertOp;
};
interface YOpsError {
    code: string;
    message: string;
    op_index: number;
}
interface YOpsWarning {
    code: 'DEPRECATED_FIELD';
    message: string;
    op_index: number;
    op: string;
    field: string;
    deprecated_in: string;
    replacement_field?: string;
}
interface YOpsResult {
    ok: boolean;
    doc: YValue;
    applied: number;
    error?: YOpsError;
    warnings?: YOpsWarning[];
}

/**
 * Deterministic, language-portable equality keys and ordering for YValue.
 *
 * - Strings compare by Unicode codepoint, not UTF-16 code unit. JS's
 *   default `<`/`>` and `Array.prototype.sort` compare code units, which
 *   diverges for non-BMP characters (a surrogate pair's high surrogate
 *   is in U+D800..U+DFFF, below BMP private-use chars at U+E000+, even
 *   though the codepoint it represents is U+10000+). A spec that claims
 *   portable order must compare codepoints directly.
 *
 * - `canonicalKey` encodes a value as a string by recursively sorting
 *   mapping keys by codepoint and emitting JSON-style scalars. Two
 *   YValues are equal iff their canonical encodings are equal — this
 *   gives `unique` a portable equivalence relation that does not depend
 *   on insertion order, runtime, or YAML loader.
 */

/**
 * Compare two strings by Unicode codepoint.
 *
 * Iterating a string with `for…of` (or `Symbol.iterator`) yields one
 * "character" per codepoint, automatically pairing surrogates. Each
 * yielded chunk is a 1- or 2-char string whose codepoint we read with
 * `codePointAt(0)`. We compare codepoints numerically; on a tie we
 * advance both iterators.
 */
declare function compareCodepoints(a: string, b: string): number;
declare function canonicalKey(value: YValue): string;
/**
 * Audit-facing canonical JSON serialization for YOPS document-model values.
 *
 * This intentionally reuses the same codepoint-ordered mapping rule as
 * `canonicalKey`, so equality/order helpers and audit serialization agree.
 * Today it is deliberately the same serialization function as `canonicalKey`;
 * changing one without the other would be a conscious contract change.
 * It is a YOPS canonical form; do not label it RFC 8785/JCS unless the spec
 * and tests explicitly adopt that external algorithm.
 */
declare function canonicalJson(value: YValue): string;
declare function compareYValues(a: YValue, b: YValue): number;

/**
 * @yops-dev/core — Op Category Classification
 *
 * Classifies a YOp into one of four categories using the spec.
 * Initialized via initClassify() at bootstrap; falls back to 'dtl'.
 *
 * Op-key resolution is shared with the engine via `opShape.resolveOpName`
 * so a `source`-first op like `{ source, set: ... }` classifies as DML
 * (the engine applies it as `set`), not as DTL via the `source` literal.
 */

type YOpCategory = 'ddl' | 'dml' | 'dtl' | 'dcl';
declare function classifyYOp(op: YOp): YOpCategory;

/**
 * @yops-dev/core — OpRegistry
 *
 * Maps op names to handler functions, validated against a YOpsSpec.
 * Ensures every op defined in the spec has a registered handler before
 * the engine is allowed to run.
 */

type OpResult = {
    doc: YValue;
    error?: YOpsError;
};
type OpHandler = (doc: YValue, fields: Record<string, unknown>, index: number) => OpResult;
declare class OpRegistry {
    readonly spec: YOpsSpec;
    private handlers;
    constructor(spec: YOpsSpec);
    /**
     * Register a handler for a spec-defined op.
     * Throws if opName is not present in spec.operations.
     */
    register(opName: string, handler: OpHandler): void;
    /**
     * Validate that every op in the spec has a registered handler.
     * Throws with the names of any missing ops.
     */
    validate(): void;
    /**
     * Retrieve the registered handler for an op, or undefined if not registered.
     */
    getHandler(opName: string): OpHandler | undefined;
    /**
     * Retrieve the OpSpec for an op, or undefined if not in the spec.
     */
    getOpSpec(opName: string): OpSpec | undefined;
    /**
     * Retrieve the path-field metadata for an op, or `undefined` if the op
     * isn't in the spec. Returns an empty object `{}` for an op that has
     * no path fields declared (e.g. an op the spec considers a future
     * extension that doesn't operate on paths).
     *
     * Consumers walking an op list to reason about which paths exist
     * (extractor compilers, replay engines, validators) should use this
     * instead of pattern-matching the op shape — a 19th op added later
     * works automatically as long as it declares `path_fields:` in
     * `yops.yaml`.
     */
    getPathFields(opName: string): PathFields | undefined;
    /**
     * Extract every path string the given op carries, tagged by role.
     *
     * `op` is the runtime op object (e.g. `{ move: { from: 'a', to: 'b' } }`
     * or `{ move: { from: 'a', to: 'b' }, source: { ... } }`). The function
     * resolves the inner payload, then reads each declared path field. Roles
     * line up with `PathFields`:
     *
     *   - `primary`     — the path the op operates on.
     *   - `source`      — read-from path; must exist at apply time.
     *   - `destination` — write-to path; must NOT exist at apply time.
     *
     * Returns an empty array if the op key isn't recognised, the inner
     * payload isn't a mapping, or none of the declared fields contain a
     * non-empty string. Non-string values are silently skipped (the engine
     * boundary already rejects malformed payloads).
     *
     * Op-key resolution uses the same `resolveOpName` semantics as the
     * engine: skip known metadata keys (`source`), then take the first
     * remaining key. If that key isn't a registered op (e.g. a typo, or a
     * future op this engine version doesn't know), return `[]` — never
     * fall through to a later key. Falling through would let
     * `{ frobnicate: {…}, set: { path: 'a' } }` extract \`a\` here while
     * the engine rejects the same op as UNKNOWN_OP, reintroducing the
     * exact op-key-drift class fixed for `source` ordering in #926.
     */
    getOpPaths(op: Record<string, unknown>): Array<{
        role: keyof PathFields;
        path: string;
    }>;
    /**
     * All op names defined in the spec (order: Object.keys).
     */
    get operationNames(): string[];
}

/**
 * @yops-dev/core — Spec-Driven Engine
 *
 * Factory that creates an engine from an OpRegistry.
 * Dispatches ops via registry lookup with field validation.
 * Deep clones input so the original is never mutated.
 * Fail-fast and atomic: stops at the first error and returns the original
 * document state on failure.
 */

declare function createEngine(registry: OpRegistry): {
    applyYOps: (doc: YValue, ops: YOp[]) => YOpsResult;
};

/**
 * @yops-dev/core — Error Codes
 */
declare const YOPS_ERRORS: {
    readonly PATH_NOT_FOUND: "PATH_NOT_FOUND";
    readonly ALREADY_EXISTS: "ALREADY_EXISTS";
    readonly NOT_A_MAPPING: "NOT_A_MAPPING";
    readonly NOT_A_SEQUENCE: "NOT_A_SEQUENCE";
    readonly NOT_SIBLINGS: "NOT_SIBLINGS";
    readonly NOT_FOLDABLE: "NOT_FOLDABLE";
    readonly INVALID_PATH: "INVALID_PATH";
    readonly ASSERTION_FAILED: "ASSERTION_FAILED";
    readonly UNKNOWN_OP: "UNKNOWN_OP";
    readonly INVALID_OP: "INVALID_OP";
};
type YOpsErrorCode = (typeof YOPS_ERRORS)[keyof typeof YOPS_ERRORS];

/**
 * @yops-dev/core — YAML Parse / Serialize
 *
 * parseYOpsYaml: string → YOp[]
 * formatYOps:    YOp[] → string
 *
 * The spec's normative root is `{ yops: [...] }`. The parser also accepts
 * a bare YAML array for ergonomics and backwards compatibility; the
 * serializer always emits the keyed form.
 */

interface ParseOk {
    ok: true;
    ops: YOp[];
}
interface ParseError {
    ok: false;
    error: string;
}
type ParseResult = ParseOk | ParseError;
declare function parseYOpsYaml(yamlStr: string): ParseResult;
declare function formatYOps(ops: YOp[]): string;

declare function registerAllHandlers(registry: OpRegistry): void;

/**
 * @yops-dev/core — Path Parser
 *
 * Addresses any node in a YAML document using a slash-separated path string.
 *
 * Segment types:
 *   key   — mapping key: `config/database/host`
 *   index — array index: `items/[0]`
 *   match — array key match: `users/[name=alice]/role`
 *
 * Quoted-segment escape (proposal A′ from #930): a segment that starts
 * with `"` is read as a quoted key. Inside the quotes, `\"` is a literal
 * double quote and `\\` is a literal backslash; every other character
 * (including `/`, `[`, `]`, `=`) is itself. This lets paths address keys
 * that contain reserved characters without forking the wire format —
 * `config/"db/prod"/host` resolves to the key `db/prod` under `config`.
 */

type PathSegment = {
    type: 'key';
    value: string;
} | {
    type: 'index';
    value: number;
} | {
    type: 'match';
    key: string;
    value: string;
};
/**
 * Result type for the strict parser. Used by the validator and runtime engine
 * when callers need typed quote, escape, bracket, or index-range errors.
 * `parsePath` itself stays permissive for direct-call compatibility.
 */
type ParsePathResult = {
    ok: true;
    segments: PathSegment[];
} | {
    ok: false;
    code: 'UNCLOSED_QUOTE' | 'INVALID_ESCAPE' | 'INVALID_INDEX_SYNTAX' | 'INVALID_MATCH_SYNTAX' | 'INDEX_OUT_OF_RANGE';
    message: string;
    offset: number;
};
/**
 * Strict parse: returns segments on success or a typed syntax error. Existing
 * callers should keep using `parsePath` (which is
 * permissive); this is the entry point the validator builds on.
 */
declare function tryParsePath(path: string): ParsePathResult;
/**
 * Parse a path string into an array of PathSegments.
 *
 * Permissive: invalid path syntax falls back to the legacy
 * `path.split('/')` behaviour so existing callers see no change for any
 * path that doesn't use the new escape syntax. Callers that need to
 * detect parse errors (the validator) should use `tryParsePath` instead.
 */
declare function parsePath(path: string): PathSegment[];
/**
 * Navigate a document to find the value at the given path.
 * Returns undefined if any segment cannot be followed.
 */
declare function resolvePath(doc: YValue, path: string): YValue | undefined;

declare const YOPS_V1_SPEC_DIGEST_DOMAIN: "t3x-yops-driver-spec-v1";
declare const YOPS_V1_SPEC_DIGEST: "sha256:2856688a25ab990f37019d10c0119a9967a0fb5f469c177d5f3e59ff1e508f37";
declare const YOPS_OPS_V1_PROFILE_ID: "yops.ops.v1";
declare const YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID: "yops.primitives.v2-candidate";
declare const YOPS_V1_FROZEN_OPERATION_NAMES: readonly ["define", "drop", "rename", "set", "unset", "populate", "append", "move", "clone", "nest", "split", "fold", "merge", "sort", "unique", "pick", "omit", "assert"];
declare const YOPS_PRIMITIVE_OPERATION_NAMES: readonly ["assert", "set", "unset"];
type YOpsV1OperationName = (typeof YOPS_V1_FROZEN_OPERATION_NAMES)[number];
type YOpsPrimitiveOperationName = (typeof YOPS_PRIMITIVE_OPERATION_NAMES)[number];
type YOpsRecipeProfileId = typeof YOPS_OPS_V1_PROFILE_ID | typeof YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID;
interface YOpsRecipeProfile {
    readonly id: YOpsRecipeProfileId;
    readonly status: 'frozen' | 'experimental';
    readonly operationNames: readonly YOpsV1OperationName[];
    readonly specDigestDomain: typeof YOPS_V1_SPEC_DIGEST_DOMAIN;
    readonly specDigest: typeof YOPS_V1_SPEC_DIGEST;
    readonly notes: readonly string[];
}
declare const YOPS_RECIPE_PROFILES: readonly [Readonly<{
    id: "yops.ops.v1";
    status: "frozen";
    operationNames: readonly ["define", "drop", "rename", "set", "unset", "populate", "append", "move", "clone", "nest", "split", "fold", "merge", "sort", "unique", "pick", "omit", "assert"];
    specDigestDomain: "t3x-yops-driver-spec-v1";
    specDigest: "sha256:2856688a25ab990f37019d10c0119a9967a0fb5f469c177d5f3e59ff1e508f37";
    notes: readonly string[];
}>, Readonly<{
    id: "yops.primitives.v2-candidate";
    status: "experimental";
    operationNames: readonly ["assert", "set", "unset"];
    specDigestDomain: "t3x-yops-driver-spec-v1";
    specDigest: "sha256:2856688a25ab990f37019d10c0119a9967a0fb5f469c177d5f3e59ff1e508f37";
    notes: readonly string[];
}>];
declare const YOPS_RECIPE_REPLACE_PATH_ID: "yops.recipe.replace-path.v1";
declare const YOPS_RECIPE_CLONE_PATH_ID: "yops.recipe.clone-path.v1";
declare const YOPS_RECIPE_MOVE_PATH_ID: "yops.recipe.move-path.v1";
declare const YOPS_RECIPE_RENAME_MAPPING_KEY_ID: "yops.recipe.rename-mapping-key.v1";
declare const YOPS_RECIPE_APPEND_SEQUENCE_ITEM_ID: "yops.recipe.append-sequence-item.v1";
declare const YOPS_RECIPE_PICK_MAPPING_KEYS_ID: "yops.recipe.pick-mapping-keys.v1";
declare const YOPS_RECIPE_OMIT_MAPPING_KEYS_ID: "yops.recipe.omit-mapping-keys.v1";
declare const YOPS_RECIPE_POPULATE_MAPPING_ID: "yops.recipe.populate-mapping.v1";
declare const YOPS_RECIPE_NEST_MAPPING_KEYS_ID: "yops.recipe.nest-mapping-keys.v1";
declare const YOPS_RECIPE_SPLIT_MAPPING_GROUPS_ID: "yops.recipe.split-mapping-groups.v1";
declare const YOPS_RECIPE_FOLD_MAPPING_CHILD_ID: "yops.recipe.fold-mapping-child.v1";
declare const YOPS_RECIPE_MERGE_MAPPING_KEYS_ID: "yops.recipe.merge-mapping-keys.v1";
declare const YOPS_RECIPE_SORT_SEQUENCE_ID: "yops.recipe.sort-sequence.v1";
declare const YOPS_RECIPE_UNIQUE_SEQUENCE_ID: "yops.recipe.unique-sequence.v1";
declare const YOPS_RECIPE_INVOCATION_SCHEMA: "t3x.dev/yops-recipe-invocation/v1";
declare const YOPS_RECIPE_EXPANSION_SCHEMA: "t3x.dev/yops-recipe-expansion/v1";
interface YOpsPresentPathValue {
    readonly state: 'present';
    readonly value: YValue;
}
interface YOpsAbsentPathValue {
    readonly state: 'absent';
}
type YOpsPathValue = YOpsPresentPathValue | YOpsAbsentPathValue;
interface CompileYOpsPathReplacementInput {
    readonly path: string;
    readonly base: YOpsPathValue;
    readonly target: YOpsPathValue;
}
interface CompileYOpsPathCloneInput {
    readonly from: string;
    readonly to: string;
    readonly source: YOpsPresentPathValue;
    readonly destination: YOpsAbsentPathValue;
}
interface CompileYOpsPathMoveInput extends CompileYOpsPathCloneInput {
}
interface CompileYOpsMappingKeyRenameInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly from: string;
    readonly to: string;
}
interface CompileYOpsSequenceAppendInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly value: YValue;
}
interface CompileYOpsMappingKeyOmitInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly keys: readonly string[];
}
interface CompileYOpsMappingKeyPickInput extends CompileYOpsMappingKeyOmitInput {
}
interface CompileYOpsMappingPopulateInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly values: Readonly<Record<string, YValue>>;
}
interface CompileYOpsMappingNestInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly keys: readonly string[];
    readonly under: string;
}
interface CompileYOpsMappingSplitInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly into: Readonly<Record<string, readonly string[]>>;
}
interface CompileYOpsMappingFoldInput {
    readonly path: string;
    readonly parentPath: string;
    readonly parentBase: YOpsPresentPathValue;
}
interface CompileYOpsMappingMergeInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly keys: readonly string[];
    readonly into: string;
}
interface CompileYOpsSequenceSortInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly by?: string;
    readonly order?: 'asc' | 'desc';
}
interface CompileYOpsSequenceUniqueInput {
    readonly path: string;
    readonly base: YOpsPresentPathValue;
    readonly by?: string;
}
type YOpsRecipeId = typeof YOPS_RECIPE_REPLACE_PATH_ID | typeof YOPS_RECIPE_CLONE_PATH_ID | typeof YOPS_RECIPE_MOVE_PATH_ID | typeof YOPS_RECIPE_RENAME_MAPPING_KEY_ID | typeof YOPS_RECIPE_APPEND_SEQUENCE_ITEM_ID | typeof YOPS_RECIPE_PICK_MAPPING_KEYS_ID | typeof YOPS_RECIPE_OMIT_MAPPING_KEYS_ID | typeof YOPS_RECIPE_POPULATE_MAPPING_ID | typeof YOPS_RECIPE_NEST_MAPPING_KEYS_ID | typeof YOPS_RECIPE_SPLIT_MAPPING_GROUPS_ID | typeof YOPS_RECIPE_FOLD_MAPPING_CHILD_ID | typeof YOPS_RECIPE_MERGE_MAPPING_KEYS_ID | typeof YOPS_RECIPE_SORT_SEQUENCE_ID | typeof YOPS_RECIPE_UNIQUE_SEQUENCE_ID;
type YOpsRecipeInput = CompileYOpsPathReplacementInput | CompileYOpsPathCloneInput | CompileYOpsPathMoveInput | CompileYOpsMappingKeyRenameInput | CompileYOpsSequenceAppendInput | CompileYOpsMappingKeyOmitInput | CompileYOpsMappingKeyPickInput | CompileYOpsMappingPopulateInput | CompileYOpsMappingNestInput | CompileYOpsMappingSplitInput | CompileYOpsMappingFoldInput | CompileYOpsMappingMergeInput | CompileYOpsSequenceSortInput | CompileYOpsSequenceUniqueInput;
interface YOpsRecipeCompiler {
    readonly id: YOpsRecipeId;
    readonly profile: typeof YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID;
    readonly description: string;
    readonly outputOperationNames: readonly YOpsPrimitiveOperationName[];
    compile(input: YOpsRecipeInput): readonly YOp[];
}
interface YOpsRecipeInvocation {
    readonly schema: typeof YOPS_RECIPE_INVOCATION_SCHEMA;
    readonly recipeId: YOpsRecipeId;
    readonly profile: typeof YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID;
    readonly input: YOpsRecipeInput;
    readonly why?: string;
}
interface YOpsRecipeExpansion {
    readonly schema: typeof YOPS_RECIPE_EXPANSION_SCHEMA;
    readonly recipeId: YOpsRecipeId;
    readonly profile: typeof YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID;
    readonly outputOperationNames: readonly YOpsPrimitiveOperationName[];
    readonly operationCount: number;
    readonly operations: readonly YOp[];
}
interface CompileYOpsRecipeInvocationResult {
    readonly invocation: YOpsRecipeInvocation;
    readonly invocationCanonicalJson: string;
    readonly expansion: YOpsRecipeExpansion;
    readonly expansionCanonicalJson: string;
    readonly operations: readonly YOp[];
}
interface CompileYOpsRecipeInvocationsResult {
    readonly expansions: readonly CompileYOpsRecipeInvocationResult[];
    readonly operations: readonly YOp[];
}
interface CompileYOpsOperationsToPrimitiveProfileResult {
    readonly expansions: readonly CompileYOpsRecipeInvocationResult[];
    readonly operations: readonly YOp[];
    readonly retainedOperationNames: readonly YOpsV1OperationName[];
}
declare function compileYOpsPathReplacement(input: CompileYOpsPathReplacementInput): readonly YOp[];
declare function compileYOpsPathClone(input: CompileYOpsPathCloneInput): readonly YOp[];
declare function compileYOpsPathMove(input: CompileYOpsPathMoveInput): readonly YOp[];
declare function compileYOpsMappingKeyRename(input: CompileYOpsMappingKeyRenameInput): readonly YOp[];
declare function compileYOpsMappingKeyPick(input: CompileYOpsMappingKeyPickInput): readonly YOp[];
declare function compileYOpsSequenceAppend(input: CompileYOpsSequenceAppendInput): readonly YOp[];
declare function compileYOpsMappingKeyOmit(input: CompileYOpsMappingKeyOmitInput): readonly YOp[];
declare function compileYOpsMappingPopulate(input: CompileYOpsMappingPopulateInput): readonly YOp[];
declare function compileYOpsMappingNest(input: CompileYOpsMappingNestInput): readonly YOp[];
declare function compileYOpsMappingSplit(input: CompileYOpsMappingSplitInput): readonly YOp[];
declare function compileYOpsMappingFold(input: CompileYOpsMappingFoldInput): readonly YOp[];
declare function compileYOpsMappingMerge(input: CompileYOpsMappingMergeInput): readonly YOp[];
declare function compileYOpsSequenceSort(input: CompileYOpsSequenceSortInput): readonly YOp[];
declare function compileYOpsSequenceUnique(input: CompileYOpsSequenceUniqueInput): readonly YOp[];
declare function listYOpsRecipeCompilers(): readonly YOpsRecipeCompiler[];
declare function getYOpsRecipeCompiler(id: string): YOpsRecipeCompiler | undefined;
declare function compileYOpsRecipe(id: YOpsRecipeId, input: YOpsRecipeInput): readonly YOp[];
declare function createYOpsRecipeInvocation(recipeId: YOpsRecipeId, input: YOpsRecipeInput, options?: {
    readonly why?: string;
}): YOpsRecipeInvocation;
declare function canonicalYOpsRecipeInvocation(invocation: YOpsRecipeInvocation): string;
declare function canonicalYOpsRecipeExpansion(expansion: YOpsRecipeExpansion): string;
declare function compileYOpsRecipeInvocation(invocation: YOpsRecipeInvocation): CompileYOpsRecipeInvocationResult;
declare function compileYOpsRecipeInvocations(invocations: readonly YOpsRecipeInvocation[]): CompileYOpsRecipeInvocationsResult;
declare function compileYOpsOperationsToPrimitiveProfile(input: {
    readonly base: YValue;
    readonly operations: readonly YOp[];
}): CompileYOpsOperationsToPrimitiveProfileResult;

/**
 * @yops-dev/core — Zod Schema Validation
 *
 * Provides Zod schemas for all 18 YOp types and a validateOps() helper.
 */

declare const YOpSchema: z.ZodUnion<readonly [z.ZodObject<{
    define: z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    drop: z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    rename: z.ZodObject<{
        path: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    set: z.ZodObject<{
        path: z.ZodString;
        value: z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    unset: z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    populate: z.ZodObject<{
        path: z.ZodString;
        values: z.ZodRecord<z.ZodString, z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    append: z.ZodObject<{
        path: z.ZodString;
        value: z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    move: z.ZodObject<{
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    clone: z.ZodObject<{
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    nest: z.ZodObject<{
        path: z.ZodString;
        keys: z.ZodArray<z.ZodString>;
        under: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    split: z.ZodObject<{
        path: z.ZodString;
        into: z.ZodRecord<z.ZodString, z.ZodArray<z.ZodString>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    fold: z.ZodObject<{
        path: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    merge: z.ZodObject<{
        path: z.ZodString;
        keys: z.ZodArray<z.ZodString>;
        into: z.ZodString;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    sort: z.ZodObject<{
        path: z.ZodString;
        by: z.ZodOptional<z.ZodString>;
        order: z.ZodOptional<z.ZodEnum<{
            asc: "asc";
            desc: "desc";
        }>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    unique: z.ZodObject<{
        path: z.ZodString;
        by: z.ZodOptional<z.ZodString>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    pick: z.ZodObject<{
        path: z.ZodString;
        keys: z.ZodArray<z.ZodString>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    omit: z.ZodObject<{
        path: z.ZodString;
        keys: z.ZodArray<z.ZodString>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>, z.ZodObject<{
    assert: z.ZodObject<{
        path: z.ZodString;
        equals: z.ZodOptional<z.ZodType<unknown, unknown, z.core.$ZodTypeInternals<unknown, unknown>>>;
        exists: z.ZodOptional<z.ZodBoolean>;
        type: z.ZodOptional<z.ZodEnum<{
            mapping: "mapping";
            sequence: "sequence";
            scalar: "scalar";
        }>>;
    }, z.core.$strict>;
    source: z.ZodOptional<z.ZodDiscriminatedUnion<[z.ZodObject<{
        type: z.ZodLiteral<"llm">;
        model: z.ZodOptional<z.ZodString>;
        at: z.ZodOptional<z.ZodPreprocess<z.ZodString, unknown>>;
        turn_ref: z.ZodObject<{
            turn_hash: z.ZodString;
            quote: z.ZodString;
        }, z.core.$strip>;
    }, z.core.$strip>, z.ZodObject<{
        type: z.ZodLiteral<"human">;
        author: z.ZodString;
        surface: z.ZodOptional<z.ZodEnum<{
            tree: "tree";
            script: "script";
            inline: "inline";
        }>>;
    }, z.core.$strip>], "type">>;
}, z.core.$strict>]>;
interface ValidationResult {
    valid: boolean;
    errors?: Array<{
        message: string;
        op_index: number;
    }>;
}
declare function validateOps(ops: unknown[]): ValidationResult;

type Scalar = string | number | boolean | null;

/**
 * A place is a JSON Pointer (RFC 6901). Inside a list, a step may also name the item:
 * `[date=2027-04-10]` is the item whose field `date` has that value, and `[=spring]` is that text.
 */
type Place = string;
type PlaceProblem = {
    code: 'INVALID_PLACE' | 'NOT_FOUND' | 'NOT_UNIQUE';
    message: string;
};
interface ItemName {
    /** The field that names the item. Empty when the item is a plain value and names itself. */
    field: string | null;
    value: Scalar;
}
declare const fieldStep: (name: string) => string;
declare function itemStep({ field, value }: ItemName): string;
/** Reads `[field=value]`. The step is already unescaped. */
declare function readItemStep(step: string): ItemName | undefined;
declare function readPlace(place: unknown): {
    steps: string[];
} | PlaceProblem;

interface ItemKeys {
    /** The field that names the items of the list at this place, from the schema. */
    itemKey?: (list: Place) => string | undefined;
}

/** The five words. A change is a list of them, done in order: all of them, or none. */
type Step = {
    set: Place;
    to: YValue;
    was?: YValue;
} | {
    add: YValue;
    in: Place;
    name?: string;
    before?: Place;
    after?: Place;
} | {
    remove: Place;
    was?: YValue;
} | {
    rename: Place;
    to: Scalar;
} | {
    move: Place;
    in?: Place;
    name?: string;
    before?: Place;
    after?: Place;
};
declare const STEP_ERRORS: readonly ["INVALID_STEP", "INVALID_PLACE", "INVALID_VALUE", "NOT_FOUND", "NOT_UNIQUE", "ALREADY_EXISTS", "WRONG_KIND", "WAS_DIFFERENT", "INSIDE_ITSELF"];
type StepErrorCode = (typeof STEP_ERRORS)[number];
interface StepError {
    code: StepErrorCode;
    /** The number of the step that failed, from 0. Missing when the document itself is refused. */
    step?: number;
    message: string;
}
type StepsResult = {
    ok: true;
    document: YValue;
} | {
    ok: false;
    error: StepError;
};
/** The words and the fields that each one needs or may have. */
declare const STEP_WORDS: Readonly<Record<string, {
    needs: string[];
    may: string[];
}>>;
/** What is wrong with a step that no document can correct, such as a missing field. */
declare function stepProblem(step: unknown): {
    code: StepErrorCode;
    message: string;
} | undefined;
/** Repeats the steps on a copy. The same document and steps always give the same answer. */
declare function applySteps(document: unknown, steps: readonly unknown[]): StepsResult;

/**
 * Writes the difference between two documents as steps, for a file that was edited elsewhere.
 * It never writes `rename`, because two documents cannot show what a person meant.
 */
declare function stepsBetween(before: YValue, after: YValue, { itemKey }?: ItemKeys): Step[];

/** True for one of the five words. An operation of version 1 has an object behind its name. */
declare function isStep(value: unknown): value is Step;
type StepsFromOperations = {
    ok: true;
    steps: Step[];
    document: YValue;
} | {
    ok: false;
    index: number;
    code: string;
    message: string;
};
/**
 * Writes operations of version 1 as the five words, with the same result. Renames and moves stay
 * what they are. Everything else is written as the difference that it makes.
 */
declare function stepsFromOperations(document: YValue, operations: readonly (YOp | Step)[], options?: ItemKeys): StepsFromOperations;

/**
 * A place as a path of version 1, for pages and records that still name things that way. An item
 * that such a path cannot name is shown by its list.
 */
declare function pathOfPlace(place: Place): string;
/** A path of version 1 as a place. Its item names are text, as they are written in the path. */
declare function placeOfPath(path: string): Place;
/**
 * Where a field was and is after a rename or a move. Nothing for other steps, and nothing for an
 * item of a list, because its new number depends on the document.
 */
declare function relocationOfStep(step: Step): {
    from: Place;
    to: Place;
} | undefined;
/** The places that a step touches, as paths of version 1. */
declare function pathsOfStep(step: Step): string[];

/**
 * @yops-dev/core — YOps document validator
 *
 * Pre-flight validation surface for YOps documents and op lists. Returns
 * a list of diagnostics; never throws, never auto-fixes. Stable diagnostic
 * codes are documented in `yops.yaml` under `diagnostic_codes:` and
 * mirrored here as exported constants.
 *
 * Two entry points:
 *
 *   - `validateYOpsYaml(yaml: string)` — parses YAML, unwraps the
 *     `{ yops: [...] }` envelope (or accepts a bare array), then
 *     delegates to `validateYOpsOps`.
 *
 *   - `validateYOpsOps(ops: unknown[])` — validates an already-parsed
 *     op list. Used by callers that don't pay a YAML round-trip
 *     (API, MCP, CLI, the WebUI when it has the parsed object on hand).
 *
 * Both return `YOpsDiagnostic[]`. Empty array means the document passes
 * pre-flight; presence of any diagnostic with `severity: 'error'` means
 * apply should not proceed without consumer-level intervention.
 *
 * Out of scope for this surface (deferred to follow-up PRs / consumers):
 *
 *   - Dry-run preflight against a current document (lives in
 *     `@t3x-dev/core` because it needs the engine).
 *   - `source_span` population (reserved in the type, returns null in
 *     this version; needs a position-aware YAML reader).
 *   - Auto-apply of `suggestion` text (consumers' UI decision).
 */
/**
 * A single validator finding. Stable shape: field names baked into UI
 * quick-fix logic, so changes here are breaking.
 */
interface YOpsDiagnostic {
    severity: 'error' | 'warning' | 'info';
    /** Stable code from `yops.yaml` `diagnostic_codes:`. See {@link YOPS_DIAGNOSTIC_CODES}. */
    code: string;
    message: string;
    /** Index into the op list, or `null` for envelope/document-level findings. */
    op_index: number | null;
    /**
     * Dotted path naming the field this diagnostic concerns. Always uses
     * a documented root: `document.*` for envelope-level fields,
     * `<op_name>.*` for op-level fields. UI tooling pattern-matches on
     * this; never invent your own format.
     */
    field: string | null;
    /** The offending path string, if relevant. */
    path: string | null;
    /** Human-readable quick-fix hint. Never auto-applied. */
    suggestion: string | null;
    /**
     * Reserved for editor red-lines. Always `null` in this version of
     * the validator; populated in a later PR by a position-aware YAML
     * reader.
     */
    source_span: {
        line: number;
        column: number;
    } | null;
}
/**
 * Stable diagnostic codes. Adding new codes is non-breaking; removing
 * or renaming requires a major version bump on `@t3x-dev/yops`. Each
 * code's meaning is documented in `yops.yaml` under `diagnostic_codes:`.
 */
declare const YOPS_DIAGNOSTIC_CODES: {
    readonly YOPS_INVALID_YAML: "YOPS_INVALID_YAML";
    readonly YOPS_YAML_PROFILE_UNSUPPORTED: "YOPS_YAML_PROFILE_UNSUPPORTED";
    readonly YOPS_DOCUMENT_NOT_MAPPING_OR_ARRAY: "YOPS_DOCUMENT_NOT_MAPPING_OR_ARRAY";
    readonly YOPS_DOCUMENT_YOPS_NOT_ARRAY: "YOPS_DOCUMENT_YOPS_NOT_ARRAY";
    readonly YOPS_OP_NOT_MAPPING: "YOPS_OP_NOT_MAPPING";
    readonly YOPS_OP_NO_KEY: "YOPS_OP_NO_KEY";
    readonly YOPS_OP_UNKNOWN: "YOPS_OP_UNKNOWN";
    readonly YOPS_OP_PAYLOAD_NOT_MAPPING: "YOPS_OP_PAYLOAD_NOT_MAPPING";
    readonly YOPS_OP_FIELD_MISSING: "YOPS_OP_FIELD_MISSING";
    readonly YOPS_OP_FIELD_UNKNOWN: "YOPS_OP_FIELD_UNKNOWN";
    readonly YOPS_OP_FIELD_TYPE_MISMATCH: "YOPS_OP_FIELD_TYPE_MISMATCH";
    readonly YOPS_OP_ENUM_VIOLATION: "YOPS_OP_ENUM_VIOLATION";
    readonly YOPS_OP_REFINEMENT_VIOLATION: "YOPS_OP_REFINEMENT_VIOLATION";
    readonly YOPS_PATH_EMPTY: "YOPS_PATH_EMPTY";
    readonly YOPS_PATH_UNCLOSED_QUOTE: "YOPS_PATH_UNCLOSED_QUOTE";
    readonly YOPS_PATH_INVALID_ESCAPE: "YOPS_PATH_INVALID_ESCAPE";
    readonly YOPS_PATH_INVALID_INDEX_SYNTAX: "YOPS_PATH_INVALID_INDEX_SYNTAX";
    readonly YOPS_PATH_INDEX_OUT_OF_RANGE: "YOPS_PATH_INDEX_OUT_OF_RANGE";
    readonly YOPS_PATH_INVALID_MATCH_SYNTAX: "YOPS_PATH_INVALID_MATCH_SYNTAX";
    readonly YOPS_PATH_LIKELY_DOUBLE_ESCAPED: "YOPS_PATH_LIKELY_DOUBLE_ESCAPED";
};
type YOpsDiagnosticCode = (typeof YOPS_DIAGNOSTIC_CODES)[keyof typeof YOPS_DIAGNOSTIC_CODES];
/**
 * Validate a parsed YOps op list. Returns a list of diagnostics; never
 * throws, never auto-fixes. Use this when you already have the array
 * (no YAML round-trip).
 */
declare function validateYOpsOps(ops: unknown[]): YOpsDiagnostic[];
/**
 * Validate a YAML string holding a YOps document. Accepts both the
 * normative `{ yops: [...] }` form and a bare array.
 */
declare function validateYOpsYaml(yamlStr: string): YOpsDiagnostic[];

/** Apply YOps operations to a document. */
declare const applyYOps: (doc: YValue, ops: YOp[]) => YOpsResult;
/** The parsed YOps specification. */
declare const spec: YOpsSpec;
/** The initialized op registry. */
declare const registry: OpRegistry;

export { type AppendOp, type AssertOp, type CloneOp, type CompileYOpsMappingFoldInput, type CompileYOpsMappingKeyOmitInput, type CompileYOpsMappingKeyPickInput, type CompileYOpsMappingKeyRenameInput, type CompileYOpsMappingMergeInput, type CompileYOpsMappingNestInput, type CompileYOpsMappingPopulateInput, type CompileYOpsMappingSplitInput, type CompileYOpsOperationsToPrimitiveProfileResult, type CompileYOpsPathCloneInput, type CompileYOpsPathMoveInput, type CompileYOpsPathReplacementInput, type CompileYOpsRecipeInvocationResult, type CompileYOpsRecipeInvocationsResult, type CompileYOpsSequenceAppendInput, type CompileYOpsSequenceSortInput, type CompileYOpsSequenceUniqueInput, type DefineOp, type DropOp, type FieldSpec, type FoldOp, type ItemKeys, type MergeOp, type MoveOp, type NestOp, type OmitOp, type OpHandler, OpRegistry, type OpResult, type OpSpec, type ParsePathResult, type ParseResult, type PathFields, type PathSegment, type PickOp, type Place, type PopulateOp, type RenameOp, STEP_ERRORS, STEP_WORDS, type SetOp, type SortOp, type SplitOp, type StabilityStatus, type Step, type StepError, type StepErrorCode, type StepsFromOperations, type StepsResult, type TestCase, type UniqueOp, type UnsetOp, type ValidationResult, type YDocument, YOPS_DIAGNOSTIC_CODES, YOPS_ERRORS, YOPS_OPS_V1_PROFILE_ID, YOPS_PRIMITIVE_OPERATION_NAMES, YOPS_PRIMITIVE_V2_CANDIDATE_PROFILE_ID, YOPS_RECIPE_APPEND_SEQUENCE_ITEM_ID, YOPS_RECIPE_CLONE_PATH_ID, YOPS_RECIPE_EXPANSION_SCHEMA, YOPS_RECIPE_FOLD_MAPPING_CHILD_ID, YOPS_RECIPE_INVOCATION_SCHEMA, YOPS_RECIPE_MERGE_MAPPING_KEYS_ID, YOPS_RECIPE_MOVE_PATH_ID, YOPS_RECIPE_NEST_MAPPING_KEYS_ID, YOPS_RECIPE_OMIT_MAPPING_KEYS_ID, YOPS_RECIPE_PICK_MAPPING_KEYS_ID, YOPS_RECIPE_POPULATE_MAPPING_ID, YOPS_RECIPE_PROFILES, YOPS_RECIPE_RENAME_MAPPING_KEY_ID, YOPS_RECIPE_REPLACE_PATH_ID, YOPS_RECIPE_SORT_SEQUENCE_ID, YOPS_RECIPE_SPLIT_MAPPING_GROUPS_ID, YOPS_RECIPE_UNIQUE_SEQUENCE_ID, YOPS_V1_FROZEN_OPERATION_NAMES, YOPS_V1_SPEC_DIGEST, YOPS_V1_SPEC_DIGEST_DOMAIN, type YOp, type YOpCategory, YOpSchema, type YOpsAbsentPathValue, type YOpsDiagnostic, type YOpsDiagnosticCode, type YOpsError, type YOpsErrorCode, type YOpsPathValue, type YOpsPresentPathValue, type YOpsPrimitiveOperationName, type YOpsRecipeCompiler, type YOpsRecipeExpansion, type YOpsRecipeId, type YOpsRecipeInput, type YOpsRecipeInvocation, type YOpsRecipeProfile, type YOpsRecipeProfileId, type YOpsResult, type YOpsSpec, type YOpsV1OperationName, type YOpsWarning, type YValue, applySteps, applyYOps, canonicalJson, canonicalKey, canonicalYOpsRecipeExpansion, canonicalYOpsRecipeInvocation, classifyYOp, compareCodepoints, compareYValues, compileYOpsMappingFold, compileYOpsMappingKeyOmit, compileYOpsMappingKeyPick, compileYOpsMappingKeyRename, compileYOpsMappingMerge, compileYOpsMappingNest, compileYOpsMappingPopulate, compileYOpsMappingSplit, compileYOpsOperationsToPrimitiveProfile, compileYOpsPathClone, compileYOpsPathMove, compileYOpsPathReplacement, compileYOpsRecipe, compileYOpsRecipeInvocation, compileYOpsRecipeInvocations, compileYOpsSequenceAppend, compileYOpsSequenceSort, compileYOpsSequenceUnique, createEngine, createYOpsRecipeInvocation, fieldStep, formatYOps, getYOpsRecipeCompiler, isStep, itemStep, listYOpsRecipeCompilers, parsePath, parseSpec, parseYOpsYaml, pathOfPlace, pathsOfStep, placeOfPath, readItemStep, readPlace, registerAllHandlers, registry, relocationOfStep, resolvePath, spec, stepProblem, stepsBetween, stepsFromOperations, tryParsePath, validateOps, validateYOpsOps, validateYOpsYaml };
```
