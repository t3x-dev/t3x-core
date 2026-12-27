---
"@t3x-dev/yschema": minor
"@t3x-dev/core": minor
"@t3x-dev/api-client": minor
---

Describe real Kubernetes and Compose files. Node and slot names may use capital letters and hyphens, such as `apiVersion`. Names of repeated items may also use dots and start with a number, such as `my-app` or `api.v2`. A node can hold one checked `value`, such as `kind: Deployment`. Source extraction keeps the names that the bound schema expects. Relation types and names that already worked are unchanged.
