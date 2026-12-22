# Cross-branch merges

Use a pull request (PR) to merge two branches. For a change on one branch, use
the ordinary commit flow.

1. Create a PR with `POST /api/v1/projects/{projectId}/pull-requests`.
2. Read `GET /api/v1/projects/{projectId}/pull-requests/{number}/merge-review`.
   Resolve conflicts in the PR's own review. Save choices with PATCH on the same
   path, sending `draft_id`, `expected_decision_revision`, and `decisions`.
   On a stale review, reload and check both branch heads before choosing again.
3. Once the review and project rules allow it, use
   `POST /api/v1/projects/{projectId}/pull-requests/{number}/merge`.
   Read the resulting `merge_commit_id` from the merged PR.

Standalone `/api/v1/merge/*` endpoints have been removed. Clients using those
routes must migrate to PRs. An old standalone draft cannot authorize a merge.
