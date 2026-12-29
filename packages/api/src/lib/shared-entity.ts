import type { Run, SavedComparison } from '@t3x-dev/storage';

/** What a public link shows of a run. Its prompt, inputs, trace and workflow stay private. */
export interface SharedRun {
  title: string | null;
  description: string | null;
  tags: string[];
  passed: boolean;
  score: number | null;
  latency_ms: number | null;
  total_tokens: number | null;
  model: string | null;
  assertions: Array<{ passed: boolean; message: string }>;
}

export interface SharedComparisonSide {
  model: string;
  prompt_version: string;
  run_count: number;
  pass_rate: number;
  avg_score: number;
  avg_latency_ms: number;
  avg_tokens: number;
}

export interface SharedComparison {
  title: string;
  winner: string | null;
  control: SharedComparisonSide | null;
  treatment: SharedComparisonSide | null;
}

type Fields = Record<string, unknown>;

const fields = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {};
const text = (value: unknown) => (typeof value === 'string' ? value : null);
const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

function stored(json: string | null): Fields {
  try {
    return json ? fields(JSON.parse(json)) : {};
  } catch {
    return {};
  }
}

export function sharedRun(run: Run): SharedRun {
  const result = stored(run.resultJson);
  const trace = stored(run.traceSummaryJson);
  const evaluation = fields(fields(result.run_report).eval_result);
  return {
    title: run.title,
    description: run.description,
    tags: run.tags ?? [],
    passed: typeof evaluation.passed === 'boolean' ? evaluation.passed : run.status === 'completed',
    score: number(evaluation.score),
    latency_ms: number(trace.latency_ms),
    total_tokens: number(fields(trace.tokens).total_tokens),
    model: text(stored(run.metadataJson).model),
    assertions: (Array.isArray(result.assertions) ? result.assertions : []).map((entry) => {
      const assertion = fields(entry);
      return { passed: assertion.type === 'pass', message: text(assertion.message) ?? '' };
    }),
  };
}

function sharedSide(value: unknown): SharedComparisonSide | null {
  const side = fields(value);
  const model = text(side.model);
  if (model === null) return null;
  return {
    model,
    prompt_version: text(side.prompt_version) ?? '',
    run_count: number(side.run_count) ?? 0,
    pass_rate: number(side.pass_rate) ?? 0,
    avg_score: number(side.avg_score) ?? 0,
    avg_latency_ms: number(side.avg_latency_ms) ?? 0,
    avg_tokens: number(side.avg_tokens) ?? 0,
  };
}

/** What a public link shows of a comparison. The ids of the compared runs stay private. */
export function sharedComparison(comparison: SavedComparison): SharedComparison {
  const snapshot = fields(comparison.resultSnapshot);
  return {
    title: comparison.title,
    winner: text(snapshot.winner),
    control: sharedSide(snapshot.control),
    treatment: sharedSide(snapshot.treatment),
  };
}
