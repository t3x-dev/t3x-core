---
"@t3x-dev/api-client": minor
"@t3x-dev/api": minor
---

Add `POST /v1/projects/{projectId}/workspaces/{workspaceId}/authoring/commits`, which checks a whole draft and commits it in one request. It refuses what a review would refuse, and the same request sent again finds the first commit.
