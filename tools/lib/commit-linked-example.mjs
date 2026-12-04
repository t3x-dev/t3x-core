import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { toContent } from '../official-projects.mjs';

export async function commitLinkedExample({
  request,
  projectId,
  workspaceId,
  release,
  demonstration,
  save,
  state,
}) {
  const project = '/projects/' + encodeURIComponent(projectId);
  const workspace = project + '/workspaces/' + encodeURIComponent(workspaceId);
  const authoring = workspace + '/authoring';
  const studio = project + '/schema-studio';
  if (!state.review) {
    const { workspace: draft } = await request('GET', workspace);
    if (!draft.authoringLedger) {
      await request('POST', authoring, {
        request_id: 'weekly-goals-initialize',
        expected_workspace_revision: draft.revision,
        expected_ref_head: null,
      });
    }
    const candidate = await request('POST', studio + '/candidates', {
      canonicalName: release.canonicalName,
      version: release.version,
      expectedHash: release.hash,
    });
    assert.equal(candidate.source?.hash, release.hash, 'Studio must resolve the exact release');
    const selection = { candidateIds: [candidate.id], workspaceId };
    const preview = await request('POST', studio + '/preview', selection);
    if (preview.workspace.canBind) {
      const applied = await request('POST', studio + '/apply', {
        ...selection,
        ifRevision: preview.workspace.revision,
        reviewHash: preview.reviewHash,
      });
      assert.equal(applied.outcome, 'bound');
    }
    const read = () => request('GET', authoring);
    let view = await read();
    assert.equal(view.basis.refHead, null, 'Example workspace must start on an empty main');
    assert.equal(view.currentSchema.status, 'bound');
    assert.equal(view.currentSchema.schemaHash, preview.schemaHash);
    const root = view.currentSchema.bindings[0].rootKey;
    assert.ok(root, 'The published Schema binding must specify the content root');
    const { createRepositorySemanticState } = await import('../../packages/core/dist/index.js');
    const document = createRepositorySemanticState(toContent({ [root]: demonstration })).value;
    if (!isDeepStrictEqual(view.current, document)) {
      assert.deepEqual(view.current, {}, 'Preserve existing workspace edits');
      await request('POST', authoring + '/actions', {
        request_id: 'weekly-goals-content',
        expected_workspace_revision: view.workspaceRevision,
        expected_revision: view.compositionRevision,
        expected_ref_head: null,
        operations: Object.entries(document).map(([path, value]) => ({ set: { path, value } })),
      });
      view = await read();
    }
    assert.deepEqual(view.current, document, 'Review must cover the exact sample body');
    const review = await request('POST', authoring + '/reviews', {
      request_id: 'weekly-goals-review',
      expected_workspace_revision: view.workspaceRevision,
      expected_revision: view.compositionRevision,
      expected_ref_head: null,
      reason: 'Review the Week 38 goals against their published Schema.',
    });
    const { ref_name, review_digest, ...precondition } = review.view.precondition;
    assert.equal(ref_name, 'main');
    assert.ok(review_digest && precondition.policy_digest, 'A fixed, verified Review is required');
    state.review = { transition_id: review.view.transition_id, precondition };
    await save();
  }

  // A committed Workspace is reset to a draft. Verify its last Commit against this exact Review.
  const { workspace: current } = await request('GET', workspace);
  if (current.lastCommitHash) {
    const query = new URLSearchParams({
      project_id: projectId,
      transition_id: state.review.transition_id,
    });
    const { commit } = await request(
      'GET',
      '/commits/' + encodeURIComponent(current.lastCommitHash) + '?' + query
    );
    assert.equal(commit.digest, current.lastCommitHash);
    return commit.digest;
  }
  const decided = await request('POST', workspace + '/transition/decide', {
    ...state.review,
    outcome: 'accepted',
  });
  assert.equal(decided.transition.history.observation, 'committed');
  return decided.transition.history.commit.id;
}
