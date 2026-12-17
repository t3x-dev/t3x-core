import type {
  ChangeComparison,
  ChangeVersion,
  FieldValue,
} from '@/domain/workspace-shell/changeComparison';
import { type ContentSnapshot, contentId } from '@/domain/workspace-shell/content';

const network = {
  project: 't3x-dev/project-notes',
  branch: 'main',
  workspace: '产品需求',
  objectId: 'network-settings',
  name: '网络设置',
  path: 'client.network',
};

const fields: ContentSnapshot['fields'] = {
  timeoutSeconds: { label: '超时时间', unit: '秒' },
  maxRetries: { label: '最大重试次数', unit: '次' },
  retryDelayMs: { label: '重试间隔', unit: '毫秒' },
  fallbackHost: { label: '备用地址' },
  retryPolicy: { label: '重试策略' },
  syncOnReconnect: { label: '联网后同步' },
  syncIntervalMinutes: { label: '同步间隔', unit: '分钟' },
  cacheTtlHours: { label: '缓存有效期', unit: '小时' },
  prefetchLimit: { label: '预取上限', unit: '项' },
  allowMetered: { label: '按流量计费时下载' },
  maxParallelDownloads: { label: '并行下载数' },
  backgroundSync: { label: '后台同步' },
  destinations: { label: '同步目标' },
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
  retryPolicy:
    '网络恢复后重试，连续失败三次后暂停。下次打开项目时，先检查上次同步时间，再询问是否继续。',
  syncOnReconnect: true,
  syncIntervalMinutes: 10,
  cacheTtlHours: 48,
  prefetchLimit: 20,
  allowMetered: false,
  maxParallelDownloads: 3,
  backgroundSync: true,
};

// Only scalar fields vary in this fixture.
const destinations = { devices: ['电脑', '手机'] };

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

export const previousCommit = snapshot(
  { kind: 'commit', id: 'P' },
  {
    ...committed,
    timeoutSeconds: 15,
  }
);
export const baseline = snapshot({ kind: 'commit', id: 'A' }, committed);
export const savedDraft = snapshot({ kind: 'draft', revision: 7 }, saved);
export const fixedReview = snapshot({ kind: 'review', id: 'S1', revision: 7 }, saved);
export const localCopy = snapshot({ kind: 'local', id: 'L1' }, unsaved);
export const nextDraft = snapshot({ kind: 'draft', revision: 8 }, next);
export const cleanCopy = snapshot({ kind: 'working', id: 'L2', revision: 8 }, next);

export type SavedSnapshot = ContentSnapshot & { version: { kind: 'draft'; revision: number } };
export type LocalSnapshot = ContentSnapshot & { version: { kind: 'local'; id: string } };
type Endpoint = ContentSnapshot & { version: ChangeVersion };

export function comparison(from: Endpoint, to: Endpoint) {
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
    ...network,
    from: from.version,
    to: to.version,
    result: { status: 'ready', changes },
  } satisfies ChangeComparison;
}

export const draft = comparison(baseline, savedDraft);
export const local = comparison(savedDraft, localCopy);
export const updated = comparison(baseline, nextDraft);
export const lastSave = comparison(savedDraft, nextDraft);
export const committedChanges = comparison(previousCommit, baseline);

export const receiptId = (snapshot: SavedSnapshot) => 'save:' + contentId(snapshot);
export const savedReceipt = receiptId(savedDraft);
export const updatedReceipt = receiptId(nextDraft);
