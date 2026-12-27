---
"@t3x-dev/application": minor
"@t3x-dev/api-client": minor
---

Export a State as a plain document. The State export takes a `scope`: `full-state-value` stays the default, and `document` returns only the file's own content. Content that a plain document cannot hold, such as relations, is refused with a clear message instead of being dropped.
