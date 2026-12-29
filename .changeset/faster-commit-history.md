---
'@t3x-dev/storage': patch
'@t3x-dev/api': patch
---

Commit history loads in a fixed number of reads instead of checking every older commit again for each
row. Each listed commit is still checked, and opening a commit still checks its full history. Finished
workspaces no longer slow down each commit.
