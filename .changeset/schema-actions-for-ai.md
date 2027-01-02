---
'@t3x-dev/api': patch
'@t3x-dev/mcp-lib': minor
'@t3x-dev/yschema': patch
---

The Workspace AI and MCP change a schema with the same actions as the Schema page. `t3x_schema_candidate` takes `actions`, such as adding a value or renaming a field, so an AI no longer has to send the whole schema. Rules follow a field that the AI renames or moves.
