import {
  buildRunnerValidationStatement,
  generationOperationIntroducedScalars,
  generationValueAtPath,
  parseProposalGenerationPreparation,
  parseRunnerValidationStatement,
  proposalGenerationPreparationResource,
  RUNNER_VALIDATION_PREDICATE_TYPE,
  type SourceSupportAssessment,
  verifyProposalGenerationPosture,
} from '@t3x-dev/core';
import {
  canonicalizeProtocolValue,
  type ProposalStatement,
  type ProtocolValue,
} from '@t3x-dev/transition';
import type { TransitionNativeStatementProvider } from './transition-control-plane';
import {
  PROPOSAL_GENERATION_POSTURE_PROVIDER_SOURCE,
  PROPOSAL_POSTURE_VERIFIER_ACTOR,
  PROPOSAL_POSTURE_VERIFIER_ENVIRONMENT,
  PROPOSAL_POSTURE_VERIFIER_TOOL,
  PROPOSAL_POSTURE_VERIFIER_WORKFLOW,
} from './transition-control-plane/applicable-policy';
import {
  authoringGenerationChecks,
  authoringPreparationResource,
} from './workspace-authoring-generation';
import { pureDeletionPaths } from './workspace-deletion-authorization';

export { PROPOSAL_GENERATION_POSTURE_PROVIDER_SOURCE } from './transition-control-plane/applicable-policy';

export interface ProposalGenerationSupportVerifier {
  /** Must identify a model/provider independent from the generator recorded in the Manifest. */
  provider: string;
  model: string;
  assess(input: {
    groupId: string;
    operations: ProtocolValue[];
    evidenceQuotes: string[];
    preparation: ReturnType<typeof parseProposalGenerationPreparation>;
    base: ProtocolValue;
    result: ProtocolValue;
  }): Promise<'supported' | 'unsupported' | 'indeterminate'>;
  assessClaim?(input: {
    claim: 'intent' | 'rationale';
    value: string;
    evidenceQuotes: string[];
    preparation: ReturnType<typeof parseProposalGenerationPreparation>;
    base: ProtocolValue;
    result: ProtocolValue;
  }): Promise<'supported' | 'unsupported' | 'indeterminate'>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeText(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replaceAll(/[^\p{L}\p{N}%]+/gu, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

export function evidenceQuotes(
  entries: readonly { locator: { scheme: string; value: ProtocolValue } }[]
): string[] {
  return entries.flatMap((evidence) => {
    if (evidence.locator.scheme !== 't3x.text-quote/v1' || !isRecord(evidence.locator.value)) {
      return [];
    }
    return typeof evidence.locator.value.quote === 'string' ? [evidence.locator.value.quote] : [];
  });
}

function operationName(operation: ProtocolValue): string | null {
  if (!isRecord(operation)) return null;
  const word = ['set', 'add', 'remove', 'rename', 'move'].find((name) =>
    Object.hasOwn(operation, name)
  );
  return word ?? Object.keys(operation)[0] ?? null;
}

/** The words of today, and the operations of Transitions that were saved before them. */
const DETERMINISTIC_STRUCTURAL_OPERATIONS = new Set(['move', 'nest', 'sort', 'unique']);
const NON_REPLACEMENT_OPERATIONS = new Set([
  ...DETERMINISTIC_STRUCTURAL_OPERATIONS,
  'add',
  'append',
  'define',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function quoteContainsValue(quote: string, value: string): boolean {
  const normalizedQuote = normalizeText(quote);
  const normalizedValue = normalizeText(value);
  if (normalizedValue.length === 0) return false;
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}])${escapeRegExp(normalizedValue)}(?=$|[^\\p{L}\\p{N}])`,
    'u'
  ).test(normalizedQuote);
}

function quotesSupportClaim(quotes: readonly string[], value: string): boolean {
  if (quotes.some((quote) => quoteContainsValue(quote, value))) return true;
  const clauses = value
    .split(/[.;\n]+/)
    .map((clause) => clause.trim())
    .filter(Boolean);
  return (
    clauses.length > 1 &&
    clauses.every((clause) => quotes.some((quote) => quoteContainsValue(quote, clause)))
  );
}

export function hasDeterministicSourceSupport(
  operations: readonly ProtocolValue[],
  quotes: readonly string[],
  base: ProtocolValue
) {
  const names = operations.map(operationName);
  if (names.every((name) => name !== null && DETERMINISTIC_STRUCTURAL_OPERATIONS.has(name))) {
    return true;
  }
  // The fixed semantic envelope is transport structure, not a source claim. Only
  // recognize the complete canonical bootstrap against an actually empty Base;
  // arbitrary metadata, existing documents and every business value still need support.
  const bootstrap = Object.entries({
    domain: 't3x.dev/semantic-content',
    version: 1,
    content: { trees: [], relations: [] },
  }).map(([name, value]) => [
    canonicalizeProtocolValue({ add: value, in: '', name }),
    canonicalizeProtocolValue({ set: { path: name, value } }),
  ]);
  const isEmptyDocument = isRecord(base) && Object.keys(base).length === 0;
  const hasCanonicalBootstrap =
    isEmptyDocument &&
    bootstrap.every((expected) =>
      operations.some((operation) => expected.includes(canonicalizeProtocolValue(operation)))
    );
  const values = operations.flatMap((operation) => {
    if (hasCanonicalBootstrap && bootstrap.flat().includes(canonicalizeProtocolValue(operation)))
      return [];
    let supportOperation = operation;
    if (isRecord(operation) && operationName(operation) === 'add' && isRecord(operation.add)) {
      const { key: _generatedIdentity, ...sourceBackedValue } = operation.add;
      supportOperation = { ...operation, add: sourceBackedValue } as ProtocolValue;
    }
    if (operationName(operation) === 'append' && isRecord(operation)) {
      const payload = operation.append;
      if (isRecord(payload) && isRecord(payload.value)) {
        const { key: _generatedIdentity, ...sourceBackedValue } = payload.value;
        supportOperation = { append: { ...payload, value: sourceBackedValue } };
      }
    }
    return generationOperationIntroducedScalars(
      supportOperation as unknown as Parameters<typeof generationOperationIntroducedScalars>[0]
    );
  });
  return (
    values.length > 0 &&
    values.every((value) => quotes.some((quote) => quoteContainsValue(quote, value)))
  );
}

function sameValue(left: ProtocolValue | undefined, right: ProtocolValue | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  return canonicalizeProtocolValue(left) === canonicalizeProtocolValue(right);
}

function compareResource(
  left: { uri: string; mediaType: string; digest: string },
  right: { uri: string; mediaType: string; digest: string }
): number {
  const a = canonicalizeProtocolValue(left);
  const b = canonicalizeProtocolValue(right);
  return a < b ? -1 : a > b ? 1 : 0;
}

function independentVerifier(
  verifier: ProposalGenerationSupportVerifier | undefined,
  preparation: ReturnType<typeof parseProposalGenerationPreparation>
): ProposalGenerationSupportVerifier | undefined {
  return verifier === undefined ||
    (verifier.provider === preparation.provider && verifier.model === preparation.model)
    ? undefined
    : verifier;
}

function proposalClaim(
  proposal: ProposalStatement,
  claim: 'intent' | 'rationale'
):
  | { mode: 'unspecified' }
  | {
      mode: 'stated' | 'inferred' | 'authored';
      value: string;
      evidence: Array<{ locator: { scheme: string; value: ProtocolValue } }>;
    }
  | null {
  const value = proposal.predicate[claim];
  if (value.mode === 'unspecified') return { mode: 'unspecified' };
  return {
    mode: value.mode,
    value: value.value,
    evidence: value.evidence,
  };
}

type PostureContext = Parameters<TransitionNativeStatementProvider['verify']>[0];
type GenerationAssessmentContext = Omit<PostureContext, 'effect'> & {
  operations: ProtocolValue[];
  authorizedDeletionPaths?: string[];
  /** A person saw this exact change and applied it to the Draft. */
  appliedByPerson?: boolean;
};
async function assessGeneration(
  context: GenerationAssessmentContext,
  options?: { supportVerifier?: ProposalGenerationSupportVerifier }
): ReturnType<TransitionNativeStatementProvider['verify']> {
  const preparation = parseProposalGenerationPreparation(context.preparationFacts);
  const verifier = independentVerifier(options?.supportVerifier, preparation);
  const support: SourceSupportAssessment[] = [];
  const authorizedGroup = (indexes: number[]) => {
    const paths = pureDeletionPaths(indexes.map((index) => context.operations[index]));
    return (
      paths.length > 0 && paths.every((path) => context.authorizedDeletionPaths?.includes(path))
    );
  };
  // A change that only deletes has its own confirmation.
  const appliedGroup = (indexes: number[]) =>
    context.appliedByPerson === true &&
    pureDeletionPaths(indexes.map((index) => context.operations[index])).length === 0;
  for (const binding of preparation.bindings) {
    if (binding.origin !== 'source_backed') continue;
    const operations = binding.operationIndexes.map((index) => context.operations[index]!);
    const quotes = evidenceQuotes(binding.evidence);
    if (authorizedGroup(binding.operationIndexes)) {
      support.push({
        groupId: binding.groupId,
        outcome: 'supported',
        method: 'human_confirmation',
      });
      continue;
    }
    if (hasDeterministicSourceSupport(operations, quotes, context.base.value)) {
      support.push({
        groupId: binding.groupId,
        outcome: 'supported',
        method: 'deterministic_transform',
      });
      continue;
    }
    if (verifier === undefined) {
      support.push({
        groupId: binding.groupId,
        outcome: 'indeterminate',
        method: 'independent_verifier',
      });
      continue;
    }
    support.push({
      groupId: binding.groupId,
      outcome: await verifier.assess({
        groupId: binding.groupId,
        operations,
        evidenceQuotes: quotes,
        preparation,
        base: context.base.value,
        result: context.result.value,
      }),
      method: 'independent_verifier',
    });
  }

  const claimFindings: Array<{
    severity: 'error';
    code: string;
    message: string;
    path: string;
  }> = [];
  for (const claimName of ['intent', 'rationale'] as const) {
    const claim = proposalClaim(context.proposal, claimName);
    if (claim === null || claim.mode === 'unspecified') continue;
    if (
      claimName === 'intent' &&
      preparation.profile.id === 'source_only' &&
      claim.mode !== 'stated'
    ) {
      claimFindings.push({
        severity: 'error',
        code: 'SOURCE_ONLY_CLAIM_MODE_NOT_ALLOWED',
        message: 'source_only intent must be source-backed stated content or unspecified.',
        path: '$.proposal.intent.mode',
      });
      continue;
    }
    if (claim.mode !== 'stated') continue;
    const quotes = evidenceQuotes(claim.evidence);
    let outcome: 'supported' | 'unsupported' | 'indeterminate' = quotesSupportClaim(
      quotes,
      claim.value
    )
      ? 'supported'
      : 'indeterminate';
    if (outcome === 'indeterminate' && verifier?.assessClaim !== undefined) {
      outcome = await verifier.assessClaim({
        claim: claimName,
        value: claim.value,
        evidenceQuotes: quotes,
        preparation,
        base: context.base.value,
        result: context.result.value,
      });
    }
    if (outcome !== 'supported') {
      claimFindings.push({
        severity: 'error',
        code:
          outcome === 'unsupported'
            ? 'CLAIM_SOURCE_SUPPORT_FAILED'
            : 'CLAIM_SOURCE_SUPPORT_REQUIRED',
        message:
          outcome === 'unsupported'
            ? `The cited Source does not support the stated ${claimName}.`
            : `The stated ${claimName} requires a conclusive source-support assessment.`,
        path: `$.proposal.${claimName}.evidence`,
      });
    }
  }

  const baseChanges = preparation.bindings.flatMap((binding) => {
    const operations = binding.operationIndexes.map((index) => context.operations[index]!);
    const structural = operations.every((operation) =>
      NON_REPLACEMENT_OPERATIONS.has(operationName(operation) ?? '')
    );
    return binding.paths.flatMap((path) => {
      const before = generationValueAtPath(context.base.value, path);
      const after = generationValueAtPath(context.result.value, path);
      return before !== undefined && !sameValue(before, after)
        ? [
            {
              groupId: binding.groupId,
              path,
              kind: 'explicit_claim_replacement' as const,
              structural,
            },
          ]
        : [];
    });
  });
  const replacedByPerson = baseChanges.find(
    (change) =>
      !change.structural &&
      support.every(
        ({ groupId, outcome }) => groupId !== change.groupId || outcome !== 'supported'
      ) &&
      preparation.bindings.some(
        (binding) => binding.groupId === change.groupId && appliedGroup(binding.operationIndexes)
      )
  );
  const report = verifyProposalGenerationPosture({
    preparation,
    sourceSupport: support,
    conflicts: baseChanges
      .filter(
        (conflict) =>
          !conflict.structural &&
          !preparation.bindings.some(
            (binding) =>
              binding.groupId === conflict.groupId &&
              (authorizedGroup(binding.operationIndexes) || appliedGroup(binding.operationIndexes))
          )
      )
      .map((conflict) => ({
        groupId: conflict.groupId,
        path: conflict.path,
        kind:
          support.find((assessment) => assessment.groupId === conflict.groupId)?.outcome ===
          'supported'
            ? ('source_disagreement' as const)
            : conflict.kind,
      })),
  });
  const riskFindings = preparation.bindings.flatMap((binding) => {
    const operations = binding.operationIndexes.map((index) => context.operations[index]!);
    const destructive = operations.some((operation) =>
      ['remove', 'drop', 'unset', 'omit'].includes(operationName(operation) ?? '')
    );
    return [
      ...(binding.paths.includes('$')
        ? [
            {
              severity: 'warning' as const,
              code: 'ROOT_SCOPE_CHANGE',
              message: 'Change Group affects the root document.',
              path: '$',
            },
          ]
        : []),
      ...(destructive
        ? [
            {
              severity: 'warning' as const,
              code: 'DESTRUCTIVE_OPERATION',
              message: 'Change Group contains a destructive YOp.',
              path: binding.paths[0],
            },
          ]
        : []),
    ];
  });
  const conflictFindings = baseChanges.map((conflict) => ({
    severity: 'warning' as const,
    code: 'BASE_VALUE_CONFLICT',
    message: `Change Group ${conflict.groupId} differs from the immutable Base value.`,
    path: conflict.path,
  }));
  const noEffectFindings = preparation.bindings.flatMap((binding) => {
    const changed = binding.paths.some(
      (path) =>
        !sameValue(
          generationValueAtPath(context.base.value, path),
          generationValueAtPath(context.result.value, path)
        )
    );
    return changed
      ? []
      : [
          {
            severity: 'error' as const,
            code: 'NO_EFFECT_CHANGE_GROUP',
            message: `Change Group ${binding.groupId} does not change the current Draft.`,
            path: binding.paths[0] ?? '$',
          },
        ];
  });
  const findings = [
    ...(context.authorizedDeletionPaths?.length
      ? [
          {
            severity: 'warning' as const,
            code: 'HUMAN_CONFIRMED_DELETION',
            message:
              'A human confirmed this exact deletion and version; this does not authorize new values or other changes.',
            path: context.authorizedDeletionPaths[0],
          },
        ]
      : []),
    ...(replacedByPerson
      ? [
          {
            severity: 'warning' as const,
            code: 'HUMAN_APPLIED_REPLACEMENT',
            message:
              'The new value is in the words of the AI. A person saw this exact change and applied it to the Draft.',
            path: replacedByPerson.path,
          },
        ]
      : []),
    ...report.issues.map((issue) => ({
      severity: issue.severity,
      code: issue.code,
      message: issue.message,
      path: issue.path,
    })),
    ...claimFindings,
    ...noEffectFindings,
    ...conflictFindings,
    ...riskFindings,
  ];
  const inputArtifacts = [
    preparation.profileResource,
    preparation.context.yschema,
    ...preparation.context.sources,
    ...preparation.context.memories,
    ...preparation.context.searchResults,
    preparation.context.userInstruction,
    preparation.context.prompt,
    ...(preparation.context.skill === undefined ? [] : [preparation.context.skill]),
  ].sort(compareResource);
  const inputManifest = proposalGenerationPreparationResource(
    preparation,
    `t3x://projects/${encodeURIComponent(context.projectId)}/transitions/${encodeURIComponent(
      context.transitionId
    )}/preparation`
  );
  return {
    outcome: 'statement',
    statement: buildRunnerValidationStatement({
      state: context.result,
      actor: PROPOSAL_POSTURE_VERIFIER_ACTOR,
      predicate: {
        tool: PROPOSAL_POSTURE_VERIFIER_TOOL,
        run: context.run,
        workflow: PROPOSAL_POSTURE_VERIFIER_WORKFLOW,
        environment: PROPOSAL_POSTURE_VERIFIER_ENVIRONMENT,
        inputManifest,
        inputArtifacts,
        logs: [],
        outputs: [],
        outcome:
          report.outcome === 'failed' || claimFindings.length > 0 || noEffectFindings.length > 0
            ? 'failed'
            : 'passed',
        summary:
          report.outcome === 'passed' && claimFindings.length === 0 && noEffectFindings.length === 0
            ? `${report.posture} posture verification passed.`
            : `${report.posture} posture verification failed with ${
                report.issues.filter((issue) => issue.severity === 'error').length +
                claimFindings.length +
                noEffectFindings.length
              } error(s).`,
        findings,
      },
    }),
  };
}

export function createProposalGenerationPostureProvider(options?: {
  supportVerifier?: ProposalGenerationSupportVerifier;
}): TransitionNativeStatementProvider {
  return {
    source: PROPOSAL_GENERATION_POSTURE_PROVIDER_SOURCE,
    issuer: PROPOSAL_POSTURE_VERIFIER_ACTOR,
    predicateTypes: [RUNNER_VALIDATION_PREDICATE_TYPE],
    async verify(context) {
      if (!isRecord(context.preparationFacts)) return { outcome: 'not_applicable' };
      if (context.preparationFacts.schema === 't3x.dev/proposal-generation-preparation/v1')
        return assessGeneration({ ...context, operations: context.effect.operations }, options);
      const checks = await authoringGenerationChecks(context);
      if (checks === null || checks.length === 0) return { outcome: 'not_applicable' };
      const predicates = [];
      for (const check of checks) {
        const assessed = await assessGeneration({ ...context, ...check }, options);
        if (assessed.outcome !== 'statement') throw new TypeError('Missing generation assessment');
        predicates.push(parseRunnerValidationStatement(assessed.statement).predicate);
      }
      const findings = predicates.flatMap((predicate) => predicate.findings);
      return {
        outcome: 'statement',
        statement: buildRunnerValidationStatement({
          state: context.result,
          actor: PROPOSAL_POSTURE_VERIFIER_ACTOR,
          predicate: {
            tool: PROPOSAL_POSTURE_VERIFIER_TOOL,
            run: context.run,
            workflow: PROPOSAL_POSTURE_VERIFIER_WORKFLOW,
            environment: PROPOSAL_POSTURE_VERIFIER_ENVIRONMENT,
            inputManifest: authoringPreparationResource(
              context.preparationFacts,
              context.projectId,
              context.transitionId
            ),
            inputArtifacts: [
              ...new Map(
                predicates
                  .flatMap((predicate) => predicate.inputArtifacts)
                  .map((artifact) => [canonicalizeProtocolValue(artifact), artifact])
              ).values(),
            ].sort(compareResource),
            logs: [],
            outputs: [],
            outcome: predicates.every((predicate) => predicate.outcome === 'passed')
              ? 'passed'
              : 'failed',
            summary: `Verified ${checks.length} generated authoring action(s) at their exact historical inputs.`,
            findings,
          },
        }),
      };
    },
  };
}
