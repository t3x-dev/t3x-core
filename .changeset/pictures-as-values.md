---
"@t3x-dev/yschema": minor
"@t3x-dev/storage": minor
"@t3x-dev/api": minor
---

A value can be a picture. `POST /v1/projects/{projectId}/pictures` keeps a PNG, JPEG or WebP picture of at most 2 MB, without its location and camera notes, and returns the one line of text to use as the value. T3X refuses content that names a picture the project does not have. In a Schema, `format: t3x-file` marks a text slot that holds a picture. Only people who can read the project can open its pictures, and a public project that holds pictures cannot be copied yet.
