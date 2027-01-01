---
'@t3x-dev/yops': minor
'@t3x-dev/core': minor
'@t3x-dev/application': patch
'@t3x-dev/api': patch
'@t3x-dev/storage': patch
't3x-webui': patch
---

New commits hold only the five words of YOps 2: set, add, remove, rename and move. A rename or a move
stays a rename or a move in the history. Commits that were written before stay as they are and can
still be read and checked. `@t3x-dev/yops` now exports `applySteps`, `stepsBetween` and
`stepsFromOperations`.
