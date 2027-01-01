import { shortHash } from '@/domain/format/formatters';
import { getProjectIdRepoPath } from './repoPath';

/** A saved observation cannot say where a branch points today. Keep its raw evidence intact. */
export function describePullRequestCheck(message: string) {
  const match = /^(sha256:[a-f0-9]{64}) is the current head of (.+)\.$/i.exec(message);
  return match ? `${shortHash(match[1])} was the head of ${match[2]} when checked.` : message;
}

/** Older pull requests also saved two lines that never checked anything. No page shows them. */
export function isEmptyPullRequestCheck(message: string) {
  return /No CommitV2 Statement constraint provider configured|node\(s\) in merge result|No nodes to verify/.test(
    message
  );
}

/**
 * These say whether two branches can be joined. The page says that beside Merge, as GitHub does.
 * What is left checked the content itself.
 */
const BRANCH_CHECKS = new Set([
  'source_commit',
  'target_commit',
  'base_freshness',
  'merge_simulation',
  'conflict_resolution',
]);

export function contentChecks<T extends { kind?: string }>(checks: readonly T[]): T[] {
  return checks.filter(({ kind }) => !kind || !BRANCH_CHECKS.has(kind));
}

/** A new draft is saved with a comparison that waits for somebody to start it. */
export const checksRan = (checks: readonly { kind?: string; status: string }[]) =>
  checks.length > 0 &&
  !checks.some(({ kind, status }) => kind === 'merge_simulation' && status === 'pending');

const CHECK_TITLES: Record<string, string> = {
  'Schema three-way merge': 'Schemas of both branches fit together',
  'Merged content against merged Schema': 'Values follow the Schema',
};

/** Saved checks keep the title they were saved with. */
export const checkTitle = (title: string) => CHECK_TITLES[title] ?? title;

export type CheckRecordKind = 'review' | 'validation' | 'schema' | 'pull-request';
export interface CheckRecord {
  id: string;
  address?: string | null;
  kind: CheckRecordKind;
  created_at: string;
  payload: Record<string, unknown>;
}
export interface CheckFinding {
  code: string;
  message: string;
  path: string;
  severity?: string;
  blocking?: boolean;
  file?: string;
  line?: number;
  reason?: string;
  expected?: unknown;
  actual?: unknown;
  log?: string;
}
export interface CheckItem {
  id: string;
  title: string;
  status: string;
  summary: string;
  findings: CheckFinding[];
  log?: string;
  truncated?: boolean;
  evidence?: unknown;
}
export const CHECK_KIND_LABELS: Record<CheckRecordKind, string> = {
  review: 'Review snapshot',
  validation: 'Validation run',
  schema: 'Schema run',
  'pull-request': 'PR current checks',
};
/** Canonical catch-all routes can carry an encoded segment; decode exactly once. */
export function decodeCheckRecordId(value: string | undefined): string | undefined {
  if (!value) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function entries(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(object) : [];
}
export function textValue(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}
function findings(value: unknown, defaultSeverity?: string): CheckFinding[] {
  return entries(value).map((f) => {
    const evidence = object(f.evidence_json ?? f.details);
    const assertion = object(f.assertion ?? evidence.assertion);
    const line =
      typeof f.line === 'number' && Number.isSafeInteger(f.line) && f.line > 0 ? f.line : undefined;
    const field = (key: 'expected' | 'actual') => {
      for (const source of [f, assertion, evidence])
        if (Object.hasOwn(source, key)) return source[key];
    };
    return {
      code: textValue(f.code),
      path: textValue(f.state_path ?? f.path),
      message: textValue(f.message),
      file: textValue(f.file) || undefined,
      line,
      severity: textValue(f.severity).toLowerCase() || defaultSeverity,
      blocking: f.blocking === true || f.severity === 'blocking' || undefined,
      reason: textValue(f.reason ?? f.gapQuestion ?? evidence.reason) || undefined,
      expected: field('expected'),
      actual: field('actual'),
      log: textValue(f.log_excerpt) || undefined,
    };
  });
}

function validationFindings(result: Record<string, unknown>) {
  return [
    ...findings(result.errors, 'error'),
    ...findings(result.gaps, 'gap'),
    ...findings(result.warnings, 'warning'),
    ...findings(result.findings),
  ];
}

function observedStatus(value: Record<string, unknown>): string {
  const outcomes = Array.isArray(value.outcomes) ? value.outcomes : [];
  if (value.observation !== 'observed') return 'not_observed';
  if (!outcomes.length) return 'no_conclusion';
  if (outcomes.every((o) => o === 'passed' || o === 'verified')) return 'passed';
  if (outcomes.some((o) => ['failed', 'invalid', 'denied', 'error', 'false'].includes(String(o))))
    return 'failed';
  return 'no_conclusion';
}
export function checkItems(record: CheckRecord): CheckItem[] {
  const p = record.payload;
  if (record.kind === 'review') {
    const checks = object(object(object(p.snapshot).transition).checks);
    const items: CheckItem[] = ['replay', 'validation', 'runner']
      .filter((key) => key !== 'runner' || object(checks[key]).observation === 'observed')
      .map((key) => {
        const check = object(checks[key]);
        const runs = entries(check.runs);
        const notApplicable =
          key === 'validation' &&
          p.content_validation === 'not_applicable' &&
          runs.length === 0 &&
          check.has_runs !== true &&
          check.observation !== 'observed' &&
          (!Array.isArray(check.outcomes) || check.outcomes.length === 0);
        return {
          id: key,
          title:
            {
              replay: 'Deterministic replay',
              validation: notApplicable ? 'Content validation' : 'Schema validation',
              runner: 'Runner',
            }[key] ?? key,
          status: notApplicable ? 'not_applicable' : observedStatus(check),
          summary: notApplicable
            ? 'Not applicable: no business content is being submitted. Required fields apply when content is added.'
            : Array.isArray(check.outcomes) && check.outcomes.length > 0
              ? check.outcomes.join(', ')
              : 'No conclusion recorded.',
          findings: runs.flatMap((run) => {
            const predicate = object(run.predicate);
            return key === 'validation'
              ? validationFindings(predicate)
              : findings(predicate.findings);
          }),
          evidence: check,
        };
      });
    items.push({
      id: 'integrity',
      title: 'Object integrity',
      status: checks.objectIntegrity === 'verified' ? 'passed' : 'not_observed',
      summary: 'Integrity observation saved in this review snapshot.',
      findings: [],
      evidence: checks.objectIntegrity,
    });
    return items;
  }
  if (record.kind === 'validation') {
    const detail = object(p.details);
    const steps = entries(detail.steps);
    if (!steps.length)
      return [
        {
          id: 'validation',
          title: textValue(p.workflow_name),
          status: textValue(p.status),
          summary: textValue(p.summary),
          findings: findings(detail.findings),
        },
      ];
    const byStep = new Map<string, Record<string, unknown>[]>();
    for (const finding of entries(detail.findings)) {
      const id = textValue(finding.step_run_id);
      if (!id) continue;
      const list = byStep.get(id) ?? [];
      list.push(finding);
      byStep.set(id, list);
    }
    return steps.map((step) => ({
      id: textValue(step.id),
      title: textValue(step.name),
      status: textValue(step.status),
      summary: textValue(step.summary),
      findings: findings(byStep.get(textValue(step.id))),
      log: textValue(step.log_excerpt),
      truncated: step.log_truncated === true,
      evidence: step.result_json,
    }));
  }
  if (record.kind === 'pull-request') {
    return contentChecks(entries(p.checks) as { kind?: string }[]).flatMap((entry) => {
      const check: Record<string, unknown> = entry;
      const message = textValue(check.message);
      if (check.status === 'passed' && isEmptyPullRequestCheck(message)) return [];
      return {
        id: textValue(check.checkId),
        title: checkTitle(textValue(check.title)),
        status: textValue(check.status),
        summary: describePullRequestCheck(message),
        findings:
          ['blocked', 'failed', 'warning'].includes(textValue(check.status)) && message
            ? [
                {
                  message,
                  code: textValue(check.kind),
                  path: '',
                  severity: check.status === 'warning' ? 'warning' : 'error',
                  blocking: check.status === 'blocked',
                },
              ]
            : [],
        evidence: check,
      };
    });
  }
  return [
    {
      id: 'schema',
      title: 'Schema validation',
      status: textValue(p.status),
      summary: `${p.error_count ?? 0} errors · ${p.gap_count ?? 0} gaps · ${p.fix_count ?? 0} fixes`,
      findings: validationFindings(object(object(p.result_json).validation ?? p.result_json)),
      evidence: p.result_json,
    },
  ];
}
/** The worst of the checks is the result of the run. */
function prOutcome(items: readonly CheckItem[]) {
  const has = (...statuses: string[]) => items.some((item) => statuses.includes(item.status));
  if (!items.length) return 'not_observed';
  if (has('failed')) return 'failed';
  if (has('blocked')) return 'blocked';
  if (has('pending', 'running')) return 'pending';
  if (items.every((item) => item.status === 'passed')) return 'passed';
  return has('warning') ? 'warning' : 'no_conclusion';
}

export interface PullRequestRun {
  number: number;
  source: string;
  target: string;
  actor: string;
  time: string;
  checks: Record<string, unknown>[];
}

/** Every saved run of a pull request, newest first. */
export function pullRequestRuns(record: CheckRecord): PullRequestRun[] {
  return entries(record.payload.runs).map((run) => ({
    number: Number(run.number),
    source: textValue(run.source_commit_hash),
    target: textValue(run.target_commit_hash),
    actor: textValue(run.actor_id),
    time: textValue(run.created_at),
    checks: entries(run.checks),
  }));
}

/** The record as one of its earlier runs left it. Without a choice it is the current result. */
export function atPullRequestRun(record: CheckRecord, run?: string | null, check?: string | null) {
  const runs = pullRequestRuns(record);
  const current = entries(record.payload.checks).some(({ checkId }) => checkId === check);
  const chosen = run
    ? runs.find(({ number }) => String(number) === run)
    : check && !current
      ? runs.find(({ checks }) => checks.some(({ checkId }) => checkId === check))
      : undefined;
  if (!chosen || chosen.number === runs[0]?.number) return record;
  return {
    ...record,
    created_at: chosen.time,
    payload: {
      ...record.payload,
      checks: chosen.checks,
      source_commit_hash: chosen.source,
      target_base_commit_hash: chosen.target,
      newer_run: true,
      run_number: chosen.number,
    },
  };
}

export function checkRecordView(record: CheckRecord) {
  const p = record.payload;
  const snapshot = object(p.snapshot);
  const precondition = object(object(snapshot.review).precondition);
  const items = checkItems(record);
  const detail = object(p.details);
  const stepIds = new Set(items.map((item) => item.id));
  const runFindings =
    record.kind === 'validation' && entries(detail.steps).length
      ? findings(
          entries(detail.findings).filter(
            (f) => !f.step_run_id || !stepIds.has(textValue(f.step_run_id))
          )
        )
      : [];

  const status =
    record.kind === 'pull-request'
      ? prOutcome(items)
      : record.kind !== 'review'
        ? textValue(p.status)
        : items.some((i) => i.status === 'failed')
          ? 'failed'
          : items.length &&
              items.every((i) => i.status === 'passed' || i.status === 'not_applicable')
            ? 'passed'
            : items.some((i) => i.status === 'not_observed')
              ? 'not_observed'
              : 'no_conclusion';
  return {
    title:
      record.kind === 'review'
        ? `Workspace review · revision ${precondition.workspaceRevision ?? 'unknown'}`
        : record.kind === 'validation'
          ? textValue(p.workflow_name)
          : record.kind === 'schema'
            ? `${textValue(p.schema_name)} validation`
            : `PR #${p.number} · ${textValue(p.title)}`,
    status,
    items,
    runFindings,
    workspace: textValue(p.workspace_id),
    snapshot: textValue(p.snapshot_id),
    branch: textValue(precondition.refName ?? p.source_branch),
    commit: textValue(
      p.commit_hash ??
        object(object(snapshot.objects).commit).digest ??
        object(p.recorded_outcome).commit_digest
    ),
    target:
      record.kind === 'pull-request'
        ? `${textValue(p.source_branch)} → ${textValue(p.target_branch)}`
        : textValue(p.workspace_id ?? p.commit_hash),
    notice:
      record.kind === 'review'
        ? 'Saved review evidence. This snapshot does not confirm the current Workspace revision.'
        : record.kind === 'pull-request'
          ? p.newer_run
            ? 'An earlier run. The newer ones are below.'
            : ''
          : 'Saved validation result for the recorded input. Current commit or merge eligibility is evaluated separately.',
  };
}

const priority: Record<string, number> = {
  failed: 0,
  blocked: 0,
  running: 1,
  pending: 1,
  warning: 2,
  passed: 4,
};

// PR readiness is a replaceable summary. Preserve the recorded order of
// execution steps and raw evidence elsewhere.
export function orderedPrChecks<T extends { status: string; id: string }>(
  items: readonly T[],
  name: (item: T) => string
) {
  return [...items].sort(
    (a, b) =>
      (priority[a.status] ?? 3) - (priority[b.status] ?? 3) ||
      name(a).localeCompare(name(b), 'en') ||
      a.id.localeCompare(b.id, 'en')
  );
}

export function passedCheckCount(checks: readonly { status: string }[]) {
  return `${checks.filter((item) => item.status === 'passed').length} of ${checks.length} passed`;
}

export function checksHref(
  projectId: string,
  options: {
    repositoryPath?: string;
    recordId?: string;
    checkId?: string;
    workspace?: string;
    pr?: number;
    commit?: string;
    returnTo?: string;
  } = {}
): string {
  const listPath = `${options.repositoryPath ?? getProjectIdRepoPath(projectId)}/checks`;
  const params = new URLSearchParams();
  if (options.recordId && options.checkId) params.set('check', options.checkId);
  if (options.workspace) params.set('workspace', options.workspace);
  if (options.pr) params.set('pr', String(options.pr));
  if (options.commit) params.set('commit', options.commit);
  const usesDefaultReturn = options.recordId && params.size === 0 && options.returnTo === listPath;
  if (options.returnTo && !usesDefaultReturn) params.set('returnTo', options.returnTo);
  return `${listPath}${options.recordId ? `/${encodeURIComponent(options.recordId)}` : ''}${params.size ? `?${params}` : ''}`;
}

/** Only a path within this repository (canonical or ID address) can be a return target. */
export function checksReturnTo(
  value: string | null,
  projectId: string,
  pathname: string
): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\r\n]/.test(value))
    return null;
  const currentBase = pathname.split('/').slice(0, 3).join('/');
  const bases = [getProjectIdRepoPath(projectId), currentBase];
  let target: string;
  try {
    target = decodeURIComponent(new URL(value, 'http://checks.local').pathname);
  } catch {
    return null;
  }
  return bases.some((base) => target === base || target.startsWith(`${base}/`)) &&
    !target.includes('..') &&
    !target.includes('\\')
    ? value
    : null;
}
