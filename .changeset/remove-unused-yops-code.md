---
'@t3x-dev/yops': minor
'@t3x-dev/core': minor
---

Breaking declaration for @t3x-dev/yops: the recipe compilers, their profiles and ids, and
`classifyYOp` are removed. T3X never used them, and the five words replace what they were for. The
18 operations still run, so documents and commits from before stay readable.

`@t3x-dev/core` no longer exports `classifyYOp`, `formatYOpsLog`, `parseYOpsYaml` and `YOpCategory`,
and a lint warning no longer suggests an operation that nothing applied.
