---
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/storage": minor
"@t3x-dev/mcp-lib": minor
"@t3x-dev/mcp": minor
---

Removed the built-in `preview` slot. It only stored a mark inside T3X and sent nothing anywhere. The API routes `/deployments` and `/deployments/rollback`, and the MCP groups `delivery:deploy` and `delivery:rollback`, are gone. Remove both groups from `T3X_MCP_CAPABILITIES` before upgrading, because an unknown group stops the MCP server from starting. Existing records stay in the database.
