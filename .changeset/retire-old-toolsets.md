---
"@t3x-dev/mcp": minor
"@t3x-dev/mcp-lib": minor
---

The MCP server has one set of tools. Over stdio it now offers the same tools as an app that a person connects in the Web, and `T3X_MCP_CAPABILITIES` chooses others. `T3X_TOOLSETS`, `T3X_MCP_BACKEND`, the older workflow prompt and the direct way into the database are removed: every tool goes through the T3X API.
