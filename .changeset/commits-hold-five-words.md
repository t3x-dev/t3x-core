---
'@t3x-dev/yops': minor
'@t3x-dev/core': minor
'@t3x-dev/application': patch
'@t3x-dev/api': patch
'@t3x-dev/storage': patch
---

New commits hold only the five words of YOps 2: set, add, remove, rename and move. A rename or a move
stays a rename or a move in the history. Commits that were written before stay as they are and can
still be read and checked. `@t3x-dev/yops` now exports `applySteps`, `stepsBetween` and
`stepsFromOperations`.

Breaking declaration for `@t3x-dev/yops`: none of the 18 operations, no exported function and no type of
version 1 changes. The API check names `validateOps` because a comment next to it moved in the
generated file; its signature is the same.
