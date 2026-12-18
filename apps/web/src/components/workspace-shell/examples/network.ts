import type {
  ChangeComparison,
  ChangeVersion,
  FieldValue,
} from '@/domain/workspace-shell/changeComparison';
import { type ContentSnapshot, contentId } from '@/domain/workspace-shell/content';

export type SavedSnapshot = ContentSnapshot & { version: { kind: 'draft'; revision: number } };
export type LocalSnapshot = ContentSnapshot & { version: { kind: 'local'; id: string } };
type Endpoint = ContentSnapshot & { version: ChangeVersion };

export function comparison(from: Endpoint, to: Endpoint) {
  const { project, branch, workspace, objectId, name, path, fields } = from;
  const changes = Object.entries(fields).flatMap(([key, meta]) => {
    const before = from.data[key];
    const after = to.data[key];
    if (Object.is(before, after)) return [];
    if (
      (before != null && typeof before === 'object') ||
      (after != null && typeof after === 'object')
    ) {
      // A refreshed module or a copied fixture can recreate this fixed JSON list.
      if (JSON.stringify(before) === JSON.stringify(after)) return [];
      throw new Error('Expected a scalar in the network preview');
    }
    return [{ ...meta, key, before, after }];
  });
  return {
    project,
    branch,
    workspace,
    objectId,
    name,
    path,
    from: from.version,
    to: to.version,
    result: { status: 'ready', changes },
  } satisfies ChangeComparison;
}

export const receiptId = (snapshot: SavedSnapshot) => 'save:' + contentId(snapshot);

export type Sample = ReturnType<typeof createSample>;

// The examples have their own identity, independent of the repository hosting the preview.
export function createSample(labels: {
  name: string;
  workspace: string;
  fields: ContentSnapshot['fields'];
  retryPolicy: string;
  devices: string[];
}) {
  const { fields, workspace, name } = labels;
  const network = {
    project: 't3x-dev/project-notes',
    branch: 'main',
    workspace,
    objectId: 'network-settings',
    name,
    path: 'client.network',
  };

  const common = {
    retryPolicy: null,
    syncOnReconnect: false,
    syncIntervalMinutes: 5,
    cacheTtlHours: 24,
    allowMetered: true,
    maxParallelDownloads: 6,
    backgroundSync: false,
  };

  const committed = { timeoutSeconds: 30, maxRetries: 2, fallbackHost: '', ...common };
  const saved = { timeoutSeconds: 60, maxRetries: 3, retryDelayMs: 500, ...common };
  const unsaved = { ...saved, timeoutSeconds: 90 };
  const next = {
    ...unsaved,
    retryPolicy: labels.retryPolicy,
    syncOnReconnect: true,
    syncIntervalMinutes: 10,
    cacheTtlHours: 48,
    prefetchLimit: 20,
    allowMetered: false,
    maxParallelDownloads: 3,
    backgroundSync: true,
  };

  // Only scalar fields vary in this fixture.
  const destinations = { devices: labels.devices };

  function snapshot<V extends ContentSnapshot['version']>(
    version: V,
    values: Record<string, FieldValue>
  ): ContentSnapshot & { version: V } {
    return {
      ...network,
      fields,
      version,
      data: { ...values, destinations },
    };
  }

  const previousCommit = snapshot(
    { kind: 'commit', id: 'P' },
    {
      ...committed,
      timeoutSeconds: 15,
    }
  );
  const baseline = snapshot({ kind: 'commit', id: 'A' }, committed);
  const savedDraft = snapshot({ kind: 'draft', revision: 7 }, saved);
  const fixedReview = snapshot({ kind: 'review', id: 'S1', revision: 7 }, saved);
  const localCopy = snapshot({ kind: 'local', id: 'L1' }, unsaved);
  const nextDraft = snapshot({ kind: 'draft', revision: 8 }, next);
  const cleanCopy = snapshot({ kind: 'working', id: 'L2', revision: 8 }, next);

  const draft = comparison(baseline, savedDraft);
  const local = comparison(savedDraft, localCopy);
  const updated = comparison(baseline, nextDraft);
  const lastSave = comparison(savedDraft, nextDraft);
  const committedChanges = comparison(previousCommit, baseline);

  const savedReceipt = receiptId(savedDraft);
  const updatedReceipt = receiptId(nextDraft);

  return {
    previousCommit,
    baseline,
    savedDraft,
    fixedReview,
    localCopy,
    nextDraft,
    cleanCopy,
    draft,
    local,
    updated,
    lastSave,
    committedChanges,
    savedReceipt,
    updatedReceipt,
  };
}
