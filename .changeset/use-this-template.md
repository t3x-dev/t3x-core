---
"@t3x-dev/storage": minor
"@t3x-dev/api-client": minor
"@t3x-dev/api": minor
---

"Use this" on a public project starts a private project from it, with its content or only its structure. An official template now opens as a public project at `/owner/name`, in place of a separate release page. The first commit is checked like any other change. `POST /v1/projects` accepts `template` or `copy`, a public repository reports what `use` gives, and a project reports `started_from` with the exact version and the commit that holds it. The `t3x` namespace is reserved. Existing databases need the v101 migration and access to the new `project_origins` table.
