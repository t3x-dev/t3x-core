---
"@t3x-dev/yschema": minor
---

`validateTree` now checks with the rules engine. A schema can also hold conditions between fields
(`rules` of the kind `condition` and `needed_when`), own functions (`functions`), limits that only
warn (`warn`) and meaning words (`synonyms`, `mentioned`, `choices`). Broken conditions have the new
code `RULE_BROKEN`. Messages of the checker are written in one style, and `details` names the limit
in `expected`. Documents without the new words give the same schema and the same hash as before.
