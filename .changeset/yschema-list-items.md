---
"@t3x-dev/yschema": minor
---

Add `mode: strict | guided | free` for a whole schema or a single node. Describe the contents of list and object fields with `items`, `itemKey`, `properties` and `requiredProperties`, and report the exact item that fails. Mismatches that a mode allows appear in an optional `warnings` result. Existing schemas keep their results.
