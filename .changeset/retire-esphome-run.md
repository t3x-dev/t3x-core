---
"@t3x-dev/api": minor
"@t3x-dev/api-client": minor
"@t3x-dev/core": minor
"@t3x-dev/mcp-lib": minor
"@t3x-dev/storage": minor
---

T3X no longer runs the ESPHome program in a container. Removed are the AI tool `t3x_workspace_validation`, the capabilities `runs:workspace` and `runs:workspace:trigger`, the three calls under `validation-runs` and `workspace-validation-runs`, and the ESPHome runner option of the API package. Schema checks, including the one for ESPHome devices, and results that were saved earlier stay.
