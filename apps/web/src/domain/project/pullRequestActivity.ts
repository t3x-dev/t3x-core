export interface PullRequestActivity {
  id: string;
  kind?: string;
  label: string;
  detail: string;
  actor?: string;
  audit?: Record<string, unknown>;
  createdAtIso?: string;
}

/** The list of comments already tells these, with their words. */
const TOLD_BY_COMMENTS = new Set([
  'commented',
  'comment_answered',
  'comment_resolved',
  'comment_reopened',
]);
/** T3X does these by itself whenever a branch moves. */
const ROUTINE = new Set(['checks_reran', 'status_changed', 'base_updated']);

export const isRoutine = ({ kind = '' }: PullRequestActivity) => ROUTINE.has(kind);

type Moment<C> =
  | { kind: 'comments'; id: string; comments: C[] }
  | { kind: 'events'; id: string; events: PullRequestActivity[] };

/** What people said and what happened, oldest first. Neighbours of one kind stay together. */
export function conversation<C extends { id: string; created_at: string }>(
  comments: readonly C[],
  activity: readonly PullRequestActivity[]
): Moment<C>[] {
  const moments: Moment<C>[] = [];
  const entries = [
    ...activity
      .filter(({ kind = '' }) => !TOLD_BY_COMMENTS.has(kind))
      .map((event) => ({ at: event.createdAtIso ?? '', event, comment: undefined })),
    ...comments.map((comment) => ({ at: comment.created_at, event: undefined, comment })),
  ].sort((left, right) => (Date.parse(left.at) || 0) - (Date.parse(right.at) || 0));
  for (const { event, comment } of entries) {
    const last = moments.at(-1);
    if (event) {
      if (last?.kind === 'events') last.events.push(event);
      else moments.push({ kind: 'events', id: event.id, events: [event] });
    } else if (last?.kind === 'comments') last.comments.push(comment);
    else moments.push({ kind: 'comments', id: comment.id, comments: [comment] });
  }
  return moments;
}

export type ActivityVersion = {
  label: 'Source' | 'Target' | 'Result commit';
  commit: string;
  previous?: string;
  branch?: string;
};

function record(value: unknown) {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function commitId(value: unknown) {
  return typeof value === 'string' && /^(sha256:)?[0-9a-f]{64}$/.test(value) ? value : undefined;
}

const shortValue = (value: unknown) => {
  const raw = JSON.stringify(value) ?? '—';
  return raw.length > 100 ? raw.slice(0, 99) + '…' : raw;
};

/** A change is recorded by its section, the place inside it and, in a list, the item. */
function changePlace(id: string) {
  try {
    const [node, path, item] = JSON.parse(id) as unknown[];
    if (typeof node !== 'string' || typeof path !== 'string') return id;
    return node + path + (typeof item === 'string' ? ': ' + item : '');
  } catch {
    return id;
  }
}

function recordedChoices(value: unknown, single: unknown) {
  const decisions = record(value);
  const rows: Array<{ path: string; label: string; values?: string[] }> = [];
  if (!decisions) return rows;
  const choices = record(single);
  for (const [id, choice] of Object.entries(choices ?? {})) {
    const path = changePlace(id);
    if (choice === 'source') rows.push({ path, label: 'Reviewed' });
    else if (choice === 'target') rows.push({ path, label: 'Not used' });
    else if (Object.hasOwn(record(choice) ?? {}, 'value'))
      rows.push({ path, label: 'Own value', values: [shortValue(record(choice)!.value)] });
  }
  // Older records say it per section. With single choices, that would repeat them.
  const sections: Record<string, unknown> = choices ? {} : decisions;
  for (const [path, resolution] of Object.entries(record(sections.conflictResolutions) ?? {})) {
    if (resolution === 'source' || resolution === 'target' || resolution === 'both')
      rows.push({ path, label: resolution === 'both' ? 'Both branches' : 'From ' + resolution });
    else {
      const edit = record(record(resolution)?.edit);
      if (!edit) continue;
      const slots = Object.entries(record(edit.slots) ?? {});
      const values = slots.slice(0, 4).map(([key, value]) => key + ' = ' + shortValue(value));
      if (slots.length > values.length)
        values.push('+' + (slots.length - values.length) + ' more in Details');
      rows.push({ path, label: 'Edited value', ...(values.length ? { values } : {}) });
    }
  }
  for (const [key, label] of [
    ['keepFromSource', 'Kept from source'],
    ['keepFromTarget', 'Kept from target'],
  ] as const) {
    const paths = sections[key];
    if (Array.isArray(paths))
      for (const path of paths) if (typeof path === 'string' && path) rows.push({ path, label });
  }
  for (const [path, choice] of Object.entries(
    record(record(decisions.schemaResolution)?.choices) ?? {}
  )) {
    if (choice === 'source' || choice === 'target')
      rows.push({ path, label: 'Schema from ' + choice });
    else if (record(choice)?.remove === true) rows.push({ path, label: 'Removed definition' });
    else if (Object.hasOwn(record(choice) ?? {}, 'value'))
      rows.push({ path, label: 'Custom definition' });
  }
  return rows;
}

/** They only repeat what the name and the status of the event say. */
const OWN_MESSAGES = [
  'Pull request created. Merge readiness checks are queued.',
  'Pull request closed without merging.',
  'Pull request reopened.',
  'Pull request moved to blocked because a reviewed branch head changed.',
];

/** Never fill a historical event with the current branch heads or a later check. */
export function activityFacts(item: PullRequestActivity) {
  const data = item.audit;
  const versions: ActivityVersion[] = [];
  for (const role of ['source', 'target'] as const) {
    const commit = commitId(data?.[role + '_commit_id']);
    if (!commit) continue;
    const previous = commitId(data?.['previous_' + role + '_commit_id']);
    versions.push({
      label: role === 'source' ? 'Source' : 'Target',
      commit,
      previous: previous !== commit ? previous : undefined,
      branch: text(data?.[role + '_branch']),
    });
  }
  const result = commitId(data?.merge_commit_id);
  if (item.kind === 'merged' && result)
    versions.push({ label: 'Result commit', commit: result, branch: text(data?.target_branch) });
  const actor = record(data?.actor);
  // Older local close events used a placeholder, independent of who is viewing the PR.
  const by = item.actor === 'current-user' ? undefined : text(item.actor);
  const delegate = by && actor?.id === by ? text(record(actor?.delegator)?.id) : undefined;
  const status = text(data?.status) ?? text(data?.outcome);
  const previous = text(data?.previous_status);
  const error = text(data?.error);
  // Machine-generated messages include full hashes or draft IDs. Preserve the
  // original text in the disclosure, without showing those twice in the row.
  const summarized = Boolean(
    OWN_MESSAGES.includes(item.detail) ||
      (item.kind === 'checks_reran' &&
        status &&
        item.detail.startsWith('Deterministic merge readiness prepared in draft ')) ||
      (item.kind === 'merged' &&
        result &&
        item.detail.startsWith('Merged ') &&
        item.detail.endsWith(result + '.')) ||
      (item.kind === 'base_updated' &&
        versions.length === 2 &&
        item.detail.startsWith('Refreshed reviewed commits to ')) ||
      (item.kind === 'status_changed' &&
        previous &&
        status &&
        item.detail === `Pull request moved from ${previous} to ${status}.`)
  );
  return {
    versions,
    by,
    delegate,
    status,
    previous,
    summarized,
    choices: recordedChoices(data?.decisions, data?.choices),
    message: summarized ? error : item.detail,
  };
}
