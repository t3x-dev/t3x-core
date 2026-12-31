---
"@t3x-dev/storage": minor
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/mcp-lib": minor
---

A connected AI app commits on a branch, never straight to main, opens a pull request and merges it. It asks the person
before the pull request and before the merge, and merges only the version that got the yes. Ticking Reviewed keeps that version. A failed check names the
place and the problem, so the app corrects its own value, and `t3x_context` lists the open pull
requests for a new chat. Three new
tools do this: `t3x_create_pull_request`, `t3x_read_pull_request` and `t3x_merge_pull_request`. The
owner's switch "AI apps may merge" is on for new projects. Earlier projects and connections keep the
rights they had.
