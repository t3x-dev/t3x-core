---
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/storage": minor
---

Drop eight more database tables that no function uses any more: `content_snapshots`, `deploy_agents`, `recipes`, `repository_run_requests`, `runs`, `saved_comparisons`, `source_text_revisions` and `workspace_deliveries`. A table that still holds rows is kept. The evidence of a conversation no longer has a `revisions` list, which was always empty, and the client no longer exports `SourceEvidenceRevision`.
