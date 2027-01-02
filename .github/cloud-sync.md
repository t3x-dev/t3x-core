# Cloud Sync Candidate Automation

The `Integration - Prepare Cloud Sync Candidate` workflow converts an accepted Core `dev` revision
into a reviewable branch from `t3x-dev/t3x-cloud` `dev`. It deliberately stops
before creating a pull request. After review and merge to Cloud `dev`, a
maintainer can select an approved revision for Web Preview. Promotion from
`dev` to `main` remains the production gate.

## Repository setup

Choose one credential for `t3x-dev/t3x-cloud`. The workflow needs
`Contents: Read and write` on that repository to read `dev` and create a
candidate branch. The built-in Core token keeps read-only access to Core.

- **GitHub App.** Install a dedicated App on the Cloud repository. In Core
  Actions settings, add the secret `CLOUD_SYNC_APP_PRIVATE_KEY`, then set the
  variable `CLOUD_SYNC_APP_CLIENT_ID` to select the App. Each run requests a
  short-lived installation token restricted to Cloud. The App action revokes it
  at job cleanup. An App configuration or issuance error stops the run.
- **Existing token.** Leave the client ID variable unset and store a
  fine-grained token in the Core Actions secret `CLOUD_SYNC_TOKEN`. Restrict
  it to Cloud and make sure the organization has approved it. Rotate it before
  expiry. A copied installation token expires and cannot renew itself.

Neither checkout persists credentials in Git configuration. After checkout,
the push step alone receives the selected token. The workflow needs no
pull-request, administration, environment or deployment permissions.

## Result

Relevant pushes to Core `dev` prepare an immutable Cloud branch named after
the first 12 digits of the source SHA, for example `sync/core-e05165ed747e`.
The full commit is recorded in `vendor/t3x/manifest.json`.

1. Pack the internal Core packages consumed by Cloud.
2. Update the artifact manifest, dependency pins and lockfile.
3. Synchronize the shared Web baseline while preserving Cloud overlays.
4. Refresh the PostgreSQL compatibility contract and recovery fixture.
5. Verify artifact hashes, Web drift, database compatibility and recovery evidence.
6. Push the candidate branch and print a `dev` PR link for a human to open.

If the branch already exists, the workflow never force-pushes it. Delete an
abandoned candidate branch before intentionally regenerating it.

Manual workflow runs are also restricted to the `dev` ref, so an unreviewed
feature branch cannot be turned into a Cloud candidate through this workflow.

## Recovery and handoff

For HTTP 403 at Cloud checkout, confirm that the selected App installation or
token grants access to the repository and can read `dev`. If checkout succeeds
and the push fails, also check write permission and the branch rules for
`sync/core-*`. A local checkout uses different credentials. Keep secrets out
of issue reports, logs and PRs.

After correcting access, dispatch this workflow on `dev` and verify its source
SHA and branch result. A failed remote lookup stops the run. An existing
candidate stays unchanged.

To inspect a candidate locally, use clean, disposable sibling checkouts of
the reviewed Core revision and Cloud `dev`. Start in Core with Node 22.

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm build
node tools/sync-cloud-candidate.mjs --cloud-root ../t3x-cloud
cd ../t3x-cloud
corepack pnpm install --lockfile-only --no-frozen-lockfile
corepack pnpm core:verify
corepack pnpm core:web:check
T3X_CORE_ROOT=../t3x-core corepack pnpm core:database:check
corepack pnpm recovery:check
git diff --check
```

Review changes to Cloud-owned Web paths alongside the shared files. A move
between layouts, for example, may require updating the receiving layout in
Cloud. Merging to Cloud `dev` qualifies a revision for a manual Web Preview.
Check the actual preview revision before acceptance. API staging follows its
own watched paths. Promotion from `dev` to `main` remains separate.
