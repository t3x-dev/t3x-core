import { describe, expect, it } from 'vitest';
import { activityFacts, type PullRequestActivity } from '@/domain/project/pullRequestActivity';

const source = 'sha256:' + 'a'.repeat(64);
const target = 'sha256:' + 'b'.repeat(64);
const old = 'sha256:' + 'c'.repeat(64);
const result = 'sha256:' + 'd'.repeat(64);
const base: PullRequestActivity = {
  id: 'event',
  label: 'Recorded event',
  actor: 'engine',
  createdAt: 'yesterday',
  detail: 'Load only the recorded event.',
};

describe('activity evidence', () => {
  it('distinguishes a branch update from the two sides of the comparison', () => {
    const facts = activityFacts({
      ...base,
      kind: 'base_updated',
      detail: 'Refreshed reviewed commits to ' + source + ' -> ' + target + '.',
      audit: {
        source_commit_id: source,
        target_commit_id: target,
        previous_source_commit_id: old,
        previous_target_commit_id: target,
        source_branch: 'release/next',
      },
    });
    expect(facts.versions).toEqual([
      { label: 'Source', commit: source, previous: old, branch: 'release/next' },
      { label: 'Target', commit: target },
    ]);
    expect(facts.summarized).toBe(true);
  });
  it('binds a result only to a recorded merge and reads the choices without interpreting the content', () => {
    const audit = {
      decision_revision: 0,
      merge_commit_id: result,
      decisions: {
        conflictResolutions: { a: 'target', b: 'both', c: { edit: { slots: {} } }, d: false },
        keepFromTarget: ['label'],
        keepFromSource: ['summary'],
        schemaResolution: {
          choices: { size: 'source', type: { value: false }, legacy: { remove: true } },
        },
      },
    };
    const facts = activityFacts({ ...base, kind: 'merged', audit });
    expect(facts.versions).toEqual([{ label: 'Result commit', commit: result }]);
    expect(facts.revision).toBe(0);
    expect(facts.choices).toEqual([
      { path: 'a', label: 'From target' },
      { path: 'b', label: 'Both branches' },
      { path: 'c', label: 'Edited value' },
      { path: 'summary', label: 'Kept from source' },
      { path: 'label', label: 'Kept from target' },
      { path: 'size', label: 'Schema from source' },
      { path: 'type', label: 'Custom definition' },
      { path: 'legacy', label: 'Removed definition' },
    ]);
    expect(activityFacts({ ...base, kind: 'closed', audit }).versions).toEqual([]);
  });
  it('keeps comments verbatim and never converts short IDs or unstructured text to a link', () => {
    const message = 'Reviewed ' + source + '\nThen approved our plan.';
    const facts = activityFacts({
      ...base,
      kind: 'commented',
      detail: message,
      audit: { source_commit_id: 'latest', target_commit_id: 'abcdef0', decision_revision: -1 },
    });
    expect(facts.versions).toEqual([]);
    expect(facts.message).toBe(message);
    expect(facts.revision).toBeUndefined();
  });
  it('shows recorded delegation only when the actor matches and retains a blocked reason', () => {
    const audit = {
      actor: { id: 'engine', delegator: { kind: 'human', id: 'viewer' } },
      decision_revision: 2,
      outcome: 'blocked',
      error: 'Invalid result',
    };
    const facts = activityFacts({
      ...base,
      kind: 'checks_reran',
      audit,
      detail: 'Deterministic merge readiness prepared in draft draft-2.',
    });
    expect(facts.delegate).toBe('viewer');
    expect(facts.message).toBe('Invalid result');
    expect(facts.status).toBe('blocked');
    expect(activityFacts({ ...base, actor: 'someone else', audit }).delegate).toBeUndefined();
  });
  it('keeps unrecorded actors separate from the current reader', () => {
    expect(activityFacts(base).by).toBe('engine');
    expect(activityFacts({ ...base, actor: 'current-user', kind: 'closed' }).by).toBeUndefined();
    expect(activityFacts({ ...base, actor: undefined }).by).toBeUndefined();
  });
  it('summarizes only recorded edited slots, distinguishing typed values and truncation', () => {
    const slots = { name: 'false', enabled: false, count: 0, content: 'a'.repeat(180), note: null };
    const audit = { decisions: { conflictResolutions: { r: { edit: { slots } } } } };
    expect(activityFacts({ ...base, audit }).choices[0].values).toEqual([
      'name = "false"',
      'enabled = false',
      'count = 0',
      'content = "' + 'a'.repeat(98) + '…',
      '+1 more in Details',
    ]);
  });
  it('names each single choice instead of the sections they were written to', () => {
    const audit = {
      decisions: { conflictResolutions: { trip: 'target' }, keepFromSource: ['trip/food'] },
      choices: {
        [JSON.stringify(['trip', '/price'])]: 'source',
        [JSON.stringify(['trip', '/packing', '"suitcase"'])]: 'target',
        [JSON.stringify(['trip', '/hotel'])]: { value: 'Gojo' },
        unreadable: 'target',
      },
    };
    expect(activityFacts({ ...base, audit }).choices).toEqual([
      { path: 'trip/price', label: 'Approved' },
      { path: 'trip/packing: "suitcase"', label: 'Not approved' },
      { path: 'trip/hotel', label: 'Own value', values: ['"Gojo"'] },
      { path: 'unreadable', label: 'Not approved' },
    ]);
  });
  it('preserves the message for older records, malformed facts and absent data', () => {
    const facts = activityFacts({
      ...base,
      audit: {
        source_commit_id: {},
        target_commit_id: 42,
        decisions: {
          conflictResolutions: true,
          keepFromSource: [{}],
          schemaResolution: { choices: [null] },
        },
      },
    });
    expect(facts.choices).toEqual([]);
    expect(facts.versions).toEqual([]);
    expect(facts.message).toBe(base.detail);
    expect(activityFacts(base).message).toBe(base.detail);
  });
});
