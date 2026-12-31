import { currentComposition, type DraftActionLedger, replayToRevision } from '@t3x-dev/application';

/** What a document says, one entry per value. A place in a list does not count: it can shift. */
function facts(value: unknown, path = '', found = new Set<string>()): Set<string> {
  const parts = Array.isArray(value)
    ? value.map((item) => ['*', item] as const)
    : value && typeof value === 'object'
      ? Object.entries(value)
      : [];
  if (!parts.length) found.add(`${path} ${JSON.stringify(value)}`);
  for (const [key, item] of parts) facts(item, `${path}/${JSON.stringify(key)}`, found);
  return found;
}

/**
 * The edits in a draft that a commit of it would still hold. An edit that was taken back, or written
 * over by a later one, is not among them.
 */
export function standingActions(ledger: DraftActionLedger): DraftActionLedger['actions'] {
  const base = facts(ledger.base);
  const final = facts(currentComposition(ledger));
  return ledger.actions.filter((action) => {
    const before = facts(replayToRevision(ledger, action.beforeRevision));
    const after = facts(replayToRevision(ledger, action.afterRevision));
    const added = [...after].filter((fact) => !before.has(fact));
    const removed = [...before].filter((fact) => !after.has(fact));
    // A new value replaces the old one. Only an edit that adds nothing is about what it removed.
    return added.length
      ? added.some((fact) => final.has(fact) && !base.has(fact))
      : removed.some((fact) => base.has(fact) && !final.has(fact));
  });
}
