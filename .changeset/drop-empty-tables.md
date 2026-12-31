---
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/cli": minor
"@t3x-dev/storage": minor
---

Drop eleven database tables that no function uses any more: `agent_drafts`, `commit_rewrites`, `leaf_output_edits`, `extraction_feedback`, `knowledge_conflicts`, `leaf_history`, `metrics_events`, `node_modifications`, `node_relations`, `tree_relations` and `workspace_deployments`. A table that still holds rows is kept. A project no longer reports `drafts_count`, which counted the first of them.
