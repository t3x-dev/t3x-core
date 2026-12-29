---
'@t3x-dev/api': minor
'@t3x-dev/core': patch
---

Saving a workspace names a field that has the wrong shape or does not exist, instead of saving it.
Keys made from names keep accented letters readable, so "Café menu" becomes `cafe_menu`.
