---
"@t3x-dev/yops": minor
"@t3x-dev/core": minor
"@t3x-dev/application": minor
"@t3x-dev/storage": patch
"@t3x-dev/api": minor
"@t3x-dev/cli": patch
---

Write the last changes with the five words: reading a source, placing an edit, and the demo project. `t3x yops validate` and `POST /v1/yops/validate` understand the five words.

Breaking declaration for `@t3x-dev/yops`: `validateYOpsYaml`, `validateYOpsOps`, `validateOps`, `formatYOps` and their types are gone, because nothing used them. The 18 operations still run, so documents and commits from before stay readable. `@t3x-dev/core` no longer exports its own `applyYOps`, `applySourcedYOps`, `replayYOps`, `extractOpsFromEntries` and `YOpSchema`.
