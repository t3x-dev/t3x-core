# Fixed portable artifact

Task 10 under [Gate 2 Epic #1706](https://github.com/t3x-dev/t3x-core/issues/1706)
prepares one deterministic artifact from an exact verified Commit. It does not
resolve a branch name while building the artifact.

The artifact contains:

- the complete committed State and its Commit/State descriptors;
- the exact verified committed Schema definition, hash and bindings; and
- an explicit dependency manifest. Runtime resources are empty until a later
  version defines and qualifies them.

Preparation fails closed when the Commit/State pair does not match, the
committed Schema cannot be recovered, or the Schema definition does not match
its hash. The JSON bytes end with one newline and have their own SHA-256 byte
digest. The browser verifies the selected Commit, format, byte length and byte
digest before starting the download.

**Export State** on the State page offers the same file as **With schema**, for any
version that was committed under a Schema. It reads
`GET /v1/commits/{hash}/export?format=bundle` and leaves no receipt.

`t3x:portable-artifact` is an application delivery target with an immutable
preparation receipt. A prepared receipt proves only which fixed bytes were
created.

An earlier version could also assign a receipt to a built-in `preview` slot. That was
only a mark inside T3X, so it was removed in December 2026. The table
`workspace_deployments` keeps the records. Deployment to an external runtime, backup
completeness and runtime compatibility remain later work.
