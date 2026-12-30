---
"t3x-webui": patch
---

Remove website code that no page used any more, and the hidden `/dev/db` SQL page with its `T3X_ENABLE_DEV_SQL` switch. The WebUI no longer connects to the database, so its container needs no `DATABASE_URL`.
