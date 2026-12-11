# T3X project examples

Original Apache-2.0 examples with author introductions, avatars and two sample
revisions. They use the existing project, CommitV2 and presentation APIs.

Preview the import without making requests:

```sh
node tools/official-projects.mjs
```

An operator with project creation access to the reserved `t3x-dev` organization
can import them after building the application package
(`pnpm --filter @t3x-dev/application build`). The default target is localhost.
For an authenticated host, use
`T3X_TOKEN` and an HTTPS `--api` URL ending in `/api/v1`.

```sh
node tools/official-projects.mjs --apply --receipt /tmp/t3x-project-receipt.json
```

Keep the receipt outside source control. Rerunning with the same receipt resumes
incomplete presentation uploads and skips completed commits. A changed ref stops
the import. If creation succeeded but its response was lost, inspect the existing
project before retrying; the importer refuses to adopt a matching name automatically.

Projects are created private. The importer initializes the repository README and
tags from the pack and attaches its presentation to both example commits. Reruns
preserve edited repository profiles.

Publishing, catalog linkage and schema binding are
separate actions. The companion schema reference is informational until explicitly
bound. T3X avatars identify the author; they do not grant an official verification
badge. No model, container or deployment is executed by this importer.

Only mapping-root examples are supported by this initial semantic-content import.
Native documents with scalar roots and complete Skill file bundles must use a
lossless adoption path; do not convert them through this importer.

## Initialize a linked Weekly Goals example

With the workspace dependencies and Core package built, use an owner or admin token
for the selected space. This command creates and publicly publishes one repository,
one complete Schema release and one fixed Content snapshot.

```sh
node tools/weekly-goals-example.mjs \
  --api http://127.0.0.1:18284/api/v1 \
  --namespace weekly-goals-studio \
  --receipt /path/to/private/weekly-goals-receipt.json
```

Set `T3X_TOKEN` in the process environment. Use an existing private directory for the
receipt. The `schema-example` branch holds the validation sample. The reviewed
Commit on `main` contains the two demonstration goals under the published Schema.
The command verifies the three anonymous read paths and prints their Web URLs.
Reuse the receipt for this API and namespace to verify the same publications on
later runs. A withdrawn snapshot or private repository requires an operator decision.

Deployment jobs can call the same initializer from the pinned API package after
the target API is ready. It returns the project, Schema and Content links after
verifying them as an anonymous reader.

```js
import { initializeWeeklyGoalsExample } from '@t3x-dev/api/weekly-goals-example';

const links = await initializeWeeklyGoalsExample({
  api: process.env.T3X_API_URL,
  namespace: process.env.T3X_EXAMPLE_NAMESPACE,
  token: process.env.T3X_TOKEN,
  receipt: process.env.T3X_EXAMPLE_RECEIPT_PATH,
});
```

Keep one durable receipt per target API and namespace, and serialize jobs that
share it. On an ephemeral runner, supply `readReceipt()` and
`writeReceipt(record)` in place of the file path. Return the saved JSON object
or `null` on the first run, and persist each update before resolving the write.
