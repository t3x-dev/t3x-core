---
"@t3x-dev/api": minor
---

Remove the address for chat messages sent in by other programs, `POST /v1/projects/{projectId}/ingest/webhook`. Nothing used it. Other programs reach T3X through the MCP server, the command line tool or the API.
