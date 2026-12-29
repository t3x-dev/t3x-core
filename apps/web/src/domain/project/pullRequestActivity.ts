export interface PullRequestActivity {
  id: string;
  kind?: string;
  label: string;
  detail: string;
  actor?: string;
  audit?: Record<string, unknown>;
  createdAt: string;
  createdAtIso?: string;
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
    if (choice === 'source') rows.push({ path, label: 'Approved' });
    else if (choice === 'target') rows.push({ path, label: 'Not approved' });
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
  const revision = data?.decision_revision;
  const status = text(data?.status) ?? text(data?.outcome);
  const previous = text(data?.previous_status);
  const error = text(data?.error);
  // Machine-generated messages include full hashes or draft IDs. Preserve the
  // original text in the disclosure, without showing those twice in the row.
  const summarized = Boolean(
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
    revision:
      typeof revision === 'number' && Number.isSafeInteger(revision) && revision >= 0
        ? revision
        : undefined,
    choices: recordedChoices(data?.decisions, data?.choices),
    message: summarized ? error : item.detail,
  };
}
