import { historyTime } from '@/domain/format/formatters';
import { type CheckItem, type CheckRecord, object, textValue } from './checks';

export function checkExplanation(record: CheckRecord, item: CheckItem) {
  const summary = item.summary.trim();
  if (record.kind === 'review' && item.status === 'passed') {
    if (item.id === 'replay')
      return 'Replaying the recorded operations reproduced the proposed State.';
    if (item.id === 'validation') return 'The reviewed content met the Schema requirements.';
    if (item.id === 'integrity') return 'The recorded objects matched their digests.';
  }
  if (record.kind === 'review' && item.status === 'not_observed') return '';
  if (summary.toLowerCase() === item.status || item.findings.some((f) => f.message === summary))
    return '';
  return summary;
}

// Keep evidence specific to the selected check. A tool or result from one
// Statement cannot stand for all the executions when there are several.
export function reviewEvidence(record: CheckRecord, item: CheckItem) {
  if (
    record.kind !== 'review' ||
    item.status === 'not_applicable' ||
    item.status === 'not_observed'
  )
    return [];
  const snapshot = object(record.payload.snapshot);
  const change = object(object(snapshot.transition).change);
  const objects = object(snapshot.objects);
  const runs = object(item.evidence).runs;
  const predicate =
    Array.isArray(runs) && runs.length === 1 ? object(object(runs[0]).predicate) : {};
  const fields: { label: string; value: string; hash: boolean }[] = [];
  function field(label: string, value: unknown, hash = false) {
    const text = textValue(value);
    if (text) fields.push({ label, value: text, hash });
  }
  if (item.id === 'replay') {
    field('Base commit', object(object(snapshot.review).precondition).refHead, true);
    if (Array.isArray(change.operations)) field('Operations', change.operations.length);
    field('Replayed State', object(predicate.result).digest, true);
  }
  if (item.id === 'integrity') {
    field('Base State', object(objects.base).digest, true);
    field('Effect', object(objects.effect).digest, true);
    field('Result State', object(objects.result).digest, true);
    if (Array.isArray(objects.statements)) field('Statements', objects.statements.length);
  }
  if (item.id === 'validation') {
    field('Schema', object(predicate.schemaResource).digest, true);
    if (Array.isArray(predicate.fixes) && predicate.fixes.length)
      field('Fixes', predicate.fixes.length);
  }
  if (Array.isArray(runs) && runs.length > 1) field('Recorded runs', runs.length);
  const tool = object(predicate.tool);
  if (tool.name)
    field('Tool', [textValue(tool.name), textValue(tool.version)].filter(Boolean).join(' · '));
  const checkedAt = textValue(object(predicate.run).recordedAt);
  if (checkedAt) field('Checked', historyTime(checkedAt));
  return fields;
}
