import { type CheckRecord, object, textValue } from './checks';
import { elapsedTime, runDuration } from './runOverview';

interface OrderFields {
  step_index?: unknown;
  step_id?: unknown;
  parent_step_id?: unknown;
  started_at?: unknown;
  created_at?: unknown;
}

// Execution can overlap. Preserve reported sequence, never group by name or sum child durations.
export function orderedSteps<T extends OrderFields>(steps: T[]) {
  const rows = steps.map((step) => ({
    step,
    index: step.step_index,
    start: Date.parse(textValue(step.started_at)),
    created: Date.parse(textValue(step.created_at)),
  }));
  let order = 'As received · execution order unavailable';
  if (
    rows.every(({ index }) => Number.isSafeInteger(index) && Number(index) >= 0) &&
    new Set(rows.map((r) => r.index)).size === rows.length
  ) {
    rows.sort((a, b) => Number(a.index) - Number(b.index));
    order = 'Sorted by step sequence';
  } else if (rows.every((r) => Number.isFinite(r.start))) {
    rows.sort((a, b) => a.start - b.start);
    order = 'Sorted by start time';
  } else if (rows.every((r) => Number.isFinite(r.created))) {
    rows.sort((a, b) => a.created - b.created);
    order = 'Sorted by recorded time · start order unavailable';
  }

  const positions = new Map<string, number | null>();
  rows.forEach(({ step }, position) => {
    const id = textValue(step.step_id);
    if (id) positions.set(id, positions.has(id) ? null : position);
  });
  const parents = rows.map(({ step }) => positions.get(textValue(step.parent_step_id)));
  // Cache resolved chains so deep traces do not repeatedly walk the same ancestors.
  const depths = new Map<number, number | null>();
  for (const start of rows.keys()) {
    const path = new Set<number>();
    let at: number | null | undefined = start;
    while (at != null && !depths.has(at) && !path.has(at)) {
      path.add(at);
      at = parents[at];
    }
    let depth = at == null ? -1 : (depths.get(at) ?? null);
    for (const node of [...path].reverse()) {
      if (depth !== null) depth++;
      depths.set(node, depth);
    }
  }
  const entries = rows.map(({ step }, position) => {
    const parentId = textValue(step.parent_step_id);
    const depth = depths.get(position);
    return {
      step,
      position,
      parentId,
      parent: depth == null ? null : parents[position],
      depth: depth ?? 0,
    };
  });
  return { entries, order };
}

export function validationTrace(record: CheckRecord) {
  const raw = object(record.payload.details).steps;
  const steps = record.kind === 'validation' && Array.isArray(raw) ? raw.map(object) : [];
  return orderedSteps(steps);
}

export function stepSummary(step: Record<string, unknown>) {
  const result = object(step.result_json);
  return {
    name: textValue(step.name) || textValue(step.step_id) || 'Unnamed step',
    status: textValue(step.status),
    category: textValue(step.type),
    duration: elapsedTime(step.latency_ms) ?? runDuration(step),
    input: step.input !== undefined ? step.input : result.input,
    output: step.output !== undefined ? step.output : result.output,
    error: textValue(step.error) || textValue(result.error) || textValue(step.error_code),
  };
}
