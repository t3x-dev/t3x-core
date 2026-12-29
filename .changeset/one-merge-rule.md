---
"@t3x-dev/core": minor
"@t3x-dev/application": patch
"@t3x-dev/api": patch
---

Pull requests and Workspace sync now merge with the same rule. Edits to different items of a keyed list are both kept, and choosing one side of a conflict no longer drops the other side's unrelated edits. Saved merge commits still replay with the rule they were made with.
