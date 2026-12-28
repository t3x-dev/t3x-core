import type { NativeYOp as YOp } from '@t3x-dev/core';
import { resolveNativeYOpsPath as resolvePath, type NativeYValue as YValue } from '@t3x-dev/core';
import {
  applyDraftYOps,
  canonicalJson,
  cloneDocument,
  isMapping as isDocumentMapping,
} from './document';
import {
  DRAFT_ACTION_LEDGER_SCHEMA,
  type DraftActionLedger,
  type DraftActionRecord,
  type DraftDocument,
  type DraftNodeLineage,
} from './types';

export function cloneYValue<T extends DraftDocument>(value: T): T {
  return cloneDocument(value);
}

export function yValuesEqual(
  left: DraftDocument | undefined,
  right: DraftDocument | undefined
): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  if (Array.isArray(left) && Array.isArray(right))
    return (
      left.length === right.length && left.every((item, index) => yValuesEqual(item, right[index]))
    );
  if (isMapping(left) && isMapping(right)) {
    const keys = Object.keys(left);
    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && yValuesEqual(left[key], right[key]))
    );
  }
  return canonicalJson(left) === canonicalJson(right);
}

export function isMapping(
  value: DraftDocument | undefined
): value is { [key: string]: DraftDocument } {
  return isDocumentMapping(value);
}

export function mappingKeys(value: DraftDocument | undefined): readonly string[] {
  return isMapping(value) ? Object.keys(value) : [];
}

export function mappingGet(
  value: DraftDocument | undefined,
  path: string
): DraftDocument | undefined {
  if (value === undefined) return undefined;
  return resolvePath(value as YValue, path) as DraftDocument | undefined;
}

export function operationsDigest(operations: readonly YOp[]): string {
  return canonicalJson(operations);
}

export function createDraftActionLedger(base: DraftDocument): DraftActionLedger {
  const cloned = cloneYValue(base);
  return {
    schema: DRAFT_ACTION_LEDGER_SCHEMA,
    version: 1,
    base: cloned,
    compositionRevision: 0,
    actions: [],
    lineage: documentPaths(cloned).map((path) => ({
      nodeId: nodeIdForPath(path),
      path,
      fromRevision: 0,
      toRevision: null,
    })),
  };
}

/** Mapping nodes have identity; sequences are structural owners until an adapter proves item identity. */
export function documentPaths(value: DraftDocument, prefix = ''): string[] {
  if (!isMapping(value)) return prefix ? [prefix] : [''];
  return Object.keys(value)
    .sort()
    .flatMap((key) => {
      const segment = /[/[\]="\\]/.test(key) || key === '' ? JSON.stringify(key) : key;
      const path = prefix ? `${prefix}/${segment}` : segment;
      return [path, ...(isMapping(value[key]) ? documentPaths(value[key], path) : [])];
    });
}

export function lineageAt(ledger: DraftActionLedger, path: string, revision: number) {
  return ledger.lineage.find(
    (entry) =>
      entry.path === path &&
      entry.fromRevision <= revision &&
      (entry.toRevision === null || revision < entry.toRevision)
  );
}

/** `lineageAt` for many paths at one revision. */
export function lineageIndexAt(ledger: DraftActionLedger, revision: number) {
  const index = new Map<string, DraftNodeLineage>();
  for (const entry of ledger.lineage)
    if (
      !index.has(entry.path) &&
      entry.fromRevision <= revision &&
      (entry.toRevision === null || revision < entry.toRevision)
    )
      index.set(entry.path, entry);
  return index;
}

export function nodeIdForPath(path: string): string {
  return `node:${path}`;
}

function replay(
  ledger: DraftActionLedger,
  revision: number,
  capture?: (revision: number, value: DraftDocument) => void
): DraftDocument {
  if (!Number.isInteger(revision) || revision < 0 || revision > ledger.compositionRevision) {
    throw new RangeError(`Revision ${revision} is outside 0..${ledger.compositionRevision}`);
  }
  let doc = cloneYValue(ledger.base);
  capture?.(0, doc);
  for (const action of ledger.actions) {
    if (action.afterRevision > revision) break;
    const applied = applyDraftYOps(doc, action.operations);
    if (!applied.ok) {
      throw new Error(`Replay failed at action ${action.actionId}: ${applied.message}`);
    }
    doc = applied.doc;
    capture?.(action.afterRevision, doc);
  }
  return doc;
}

export function replayToRevision(ledger: DraftActionLedger, revision: number): DraftDocument {
  return replay(ledger, revision);
}

/** Project adjacent action boundaries in one canonical replay, retaining only the requested window. */
export function replayRevisionWindow(
  ledger: DraftActionLedger,
  first: number,
  last = ledger.compositionRevision
): ReadonlyMap<number, DraftDocument> {
  if (!Number.isInteger(first) || first < 0 || first > last)
    throw new RangeError(`Invalid revision window ${first}..${last}`);
  const snapshots = new Map<number, DraftDocument>();
  replay(ledger, last, (revision, value) => {
    if (revision >= first) snapshots.set(revision, value);
  });
  return snapshots;
}

export function currentComposition(ledger: DraftActionLedger): DraftDocument {
  return replayToRevision(ledger, ledger.compositionRevision);
}

export function actionById(
  ledger: DraftActionLedger,
  actionId: string
): DraftActionRecord | undefined {
  return ledger.actions.find((action) => action.actionId === actionId);
}

export function currentLineage(ledger: DraftActionLedger): readonly DraftNodeLineage[] {
  return ledger.lineage.filter((entry) => entry.toRevision === null);
}

export function lineageForNode(
  ledger: DraftActionLedger,
  nodeId: string
): DraftNodeLineage | undefined {
  return [...ledger.lineage].reverse().find((entry) => entry.nodeId === nodeId);
}
