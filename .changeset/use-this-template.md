---
"@t3x-dev/storage": minor
"@t3x-dev/api": minor
---

"Use this" on a template page starts a private project from it in one step, with the finished example or only the structure. The first commit is checked like any other change. `POST /v1/projects` accepts `template`, and a project reports `started_from` with the exact version and the commit that holds it. Existing databases need the v101 migration and access to the new `project_origins` table.
