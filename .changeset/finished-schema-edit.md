---
'@t3x-dev/api': patch
---

A schema edit that is already committed no longer comes back as a waiting change after a merge or a sync brought a newer schema. Before, the next save could undo the newer rule. A draft with nothing left to save now also follows its branch by itself.
