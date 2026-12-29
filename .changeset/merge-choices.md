---
"@t3x-dev/core": minor
"@t3x-dev/application": minor
"@t3x-dev/api": minor
---

A pull request lists every change in its merge review, and a merge takes one choice for each: take it, leave it out, or write your own value. This works for single values inside a field, list items and whole sections, also when nothing clashes. Two people adding different items to a list no longer clash. A decision per section cannot replace saved choices at merge. Decisions per section keep working, and saved merges replay with the rule they were made with.
