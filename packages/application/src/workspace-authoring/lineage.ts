import {
  isYOpsStep,
  parseNativeYOpsPath as parsePath,
  type NativeYOp as YOp,
  yopsPathOfPlace,
  yopsStepPaths,
  yopsStepRelocation,
} from '@t3x-dev/core';
import { applyDraftYOps, isMapping } from './document';
import { documentPaths, lineageIndexAt, mappingGet, nodeIdForPath, yValuesEqual } from './replay';
import type { DraftActionLedger, DraftDocument, DraftNodeCard, DraftNodeLineage } from './types';

function renameTarget(path: string, key: string): string {
  const segments = parsePath(path);
  const encoded = segments
    .slice(0, -1)
    .map((s) =>
      s.type === 'key'
        ? JSON.stringify(s.value)
        : s.type === 'index'
          ? `[${s.value}]`
          : `[${s.key}=${s.value}]`
    );
  return [...encoded, JSON.stringify(key)].join('/');
}
/** Where an entry was and is, when an edit renames or moves it. */
function relocationOf(op: YOp): { from: string; to: string } | undefined {
  if (isYOpsStep(op)) {
    const places = yopsStepRelocation(op);
    return places && { from: yopsPathOfPlace(places.from), to: yopsPathOfPlace(places.to) };
  }
  if ('rename' in op)
    return { from: op.rename.path, to: renameTarget(op.rename.path, op.rename.to) };
  return 'move' in op ? op.move : undefined;
}
/** One spelling for a path, because quoting a segment is optional. */
const pathKey = (path: string) => JSON.stringify(parsePath(path));

function pathExists(paths: string[], target: string) {
  if (paths.includes(target)) return target;
  const wanted = pathKey(target);
  return paths.find((path) => pathKey(path) === wanted);
}

export function affectedNodeCards(
  before: DraftDocument,
  after: DraftDocument,
  ledger: DraftActionLedger,
  beforeRevision = 0,
  afterRevision = ledger.compositionRevision,
  operations: readonly YOp[] = []
): DraftNodeCard[] {
  const lineageBefore = lineageIndexAt(ledger, beforeRevision);
  const lineageAfter = lineageIndexAt(ledger, afterRevision);
  const paths = [...new Set([...documentPaths(after), ...documentPaths(before)])];
  const touchedKeys = new Set(operationPaths(operations).map(pathKey));
  const touched = (path: string) => touchedKeys.has(pathKey(path));
  const changed = paths.filter(
    (path) =>
      !yValuesEqual(mappingGet(before, path), mappingGet(after, path)) ||
      lineageBefore.get(path)?.nodeId !== lineageAfter.get(path)?.nodeId
  );
  const owners = changed
    .filter((path) => {
      const b = mappingGet(before, path),
        a = mappingGet(after, path);
      // Nested mappings are represented by changed children unless structurally replaced.
      return !(isMapping(a) && isMapping(b) && !touched(path));
    })
    .filter(
      (path) =>
        !changed.some(
          (parent) =>
            parent !== path &&
            path.startsWith(`${parent}/`) &&
            (mappingGet(before, parent) === undefined ||
              mappingGet(after, parent) === undefined ||
              touched(parent))
        )
    );
  const cards = new Map<string, DraftNodeCard>();
  for (const path of owners) {
    const b = mappingGet(before, path),
      a = mappingGet(after, path);
    const identity = (a === undefined ? lineageBefore : lineageAfter).get(path);
    const nodeId = identity?.nodeId ?? nodeIdForPath(path);
    const existing = cards.get(nodeId);
    cards.set(nodeId, {
      nodeId,
      path: a === undefined && existing ? existing.path : path,
      before: existing?.before !== undefined ? existing.before : b,
      after: a !== undefined ? a : existing?.after,
      beforePath: b !== undefined ? path : existing?.beforePath,
      afterPath: a !== undefined ? path : existing?.afterPath,
    });
  }
  return [...cards.values()];
}

export function nextLineage(
  ledger: DraftActionLedger,
  operations: readonly YOp[],
  before: DraftDocument,
  _after: DraftDocument,
  afterRevision: number
): DraftNodeLineage[] {
  const lineage = ledger.lineage.map((entry) => ({ ...entry }));
  // A path has at most one current entry.
  const current = new Map(
    lineage.filter((entry) => entry.toRevision === null).map((entry) => [entry.path, entry])
  );
  const close = (entry: (typeof lineage)[number]) => {
    entry.toRevision = afterRevision;
    current.delete(entry.path);
  };
  const open = (nodeId: string, path: string) => {
    const entry = { nodeId, path, fromRevision: afterRevision, toRevision: null };
    lineage.push(entry);
    current.set(path, entry);
  };
  let doc = before;
  let paths = documentPaths(doc);
  for (const [index, op] of operations.entries()) {
    const applied = applyDraftYOps(doc, [op]);
    if (!applied.ok) throw new Error(applied.message);
    const beforePaths = paths;
    const afterPaths = documentPaths(applied.doc);
    const relocation = relocationOf(op);
    const from = relocation ? pathExists(beforePaths, relocation.from) : undefined;
    const to = relocation ? pathExists(afterPaths, relocation.to) : undefined;
    if (from !== undefined && to !== undefined) {
      for (const entry of lineage.filter(
        (e) => e.toRevision === null && (e.path === from || e.path.startsWith(`${from}/`))
      )) {
        const target = to + entry.path.slice(from.length);
        const occupied = current.get(target);
        if (occupied) close(occupied);
        if (entry !== occupied) close(entry);
        open(entry.nodeId, target);
      }
    }
    const present = new Set(afterPaths);
    for (const entry of [...current.values()]) if (!present.has(entry.path)) close(entry);
    for (const path of afterPaths)
      if (!current.has(path)) open(`${nodeIdForPath(path)}@${afterRevision}:${index}`, path);
    doc = applied.doc;
    paths = afterPaths;
  }
  return lineage;
}

/** The places that operations of a Draft or the steps of a commit touch. */
export function operationPaths(operations: readonly YOp[]): readonly string[] {
  return operations.flatMap((op) => {
    if (isYOpsStep(op)) return yopsStepPaths(op);
    const fields = Object.values(op)[0] as { path?: string; from?: string; to?: string };
    if ('move' in op) return [op.move.from, op.move.to];
    return typeof fields.path === 'string' ? [fields.path] : [];
  });
}
