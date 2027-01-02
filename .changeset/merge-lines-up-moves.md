---
'@t3x-dev/application': patch
'@t3x-dev/api': patch
---

Two branches merge by themselves when one of them moved or renamed something and the other one edited
it. The edit goes to the new place. Before, the merge stopped and asked to repeat the move by hand.
