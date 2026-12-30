# Project archive verification boundary

`packages/storage/src/backup/project-archive.ts` verifies the versioned archive
envelope and its six fixed-path payloads. An archive is untrusted input, not an
instruction to restore owners, credentials, memberships or billing information.

Verification checks:

- Exact manifest fields, canonical entry ordering and the manifest digest.
- Declared payload lengths, SHA-256 digests and configured entry/total byte limits.
- Strict UTF-8 decoding without replacement characters.
- One JSON object for `project/metadata.json`.
- One JSON object per non-empty NDJSON line for the other payloads. LF and CRLF
  are accepted; the final line delimiter is optional. Empty zero-record NDJSON
  is allowed, but blank lines are rejected rather than silently dropped.
- Exact agreement between parsed record counts and the manifest.
- A default 4 MiB encoded-byte limit per record, configurable with
  `maxRecordBytes`. A caller may also lower `maxEntryBytes` and `maxTotalBytes`.

Records are buffered individually, not as a whole archive. A valid digest cannot
make invalid JSON, an invalid record count, or an oversized record acceptable.
JSON syntax diagnostics never echo the offending private payload text.

This is **framing and integrity verification**. `valid: true` from this layer says
nothing about the meaning of the records. The project file below adds those checks.

## Repository payload domain checks

`verifyArchiveRepositoryGraph` separately checks `repository/graph.ndjson` records:

- `object`: exact `descriptor` and `canonicalJson`, verified by the protocol parser
  and canonical serializer. A matching archive checksum alone is insufficient.
- `commit`: a digest declaring membership in the source project's history.
- `ref`: a name and nullable head that must reference a declared member.

Every member, including detached history, passes the shared CommitV2 structural
verifier. Every parent must be a declared member; all required protocol objects
resolve from this archive only. Duplicate records and unknown fields are rejected.
The verifier bounds records (100,000), individual canonical objects (4 MiB), and
their combined bytes (64 MiB). Diagnostics do not disclose archived content.

The result explicitly says `structural_only`. It neither re-evaluates historical
policy nor executes deterministic replay, and historical actor IDs do not grant
current access. This helper does not prove that an exporter included every source
record, attachment or governance resource. The project file composes it with the
envelope verification and the checks below before anything is written.

## The project file

`GET /v1/export/project` writes one project as `name.t3x`, a zip of the manifest and
the six payloads. `POST /v1/import/project` makes a new private project of it, owned
by the person who imports. `packages/api/src/lib/project-file.ts` packs and checks
the file; `packages/storage/src/backup/project-records.ts` reads and writes the rows.

What travels: every version with its number, time, approval and proposal, branches,
schemas, moved items, readable views, sources with their files, and the
conversations that the person who exports may read. The file says how many
conversations of other people stayed behind. A version keeps the words it quotes,
also when the conversation around them stays behind.

What never travels: members, roles, keys, webhook secrets, share links, billing,
runs, unsaved drafts, open proposals, pull requests and their reviews, pins and
corrections of a source text. A page design arrives as a proposal.

Rules for an import:

- The file is untrusted. Everything is checked before the first row, and one
  transaction holds all rows, so a refused file leaves nothing behind.
- Every version, object, conversation and file that a record names must be in the
  same file. Data that this T3X already holds is never used to fill a gap, and its
  existence is never reported.
- Conversations, files and proposals get new ids. Versions keep their digest, because
  the digest is their content. Two people can import the same file, and neither
  learns about the other. A lookup by version without a project only considers
  projects the caller can open.
- `POST /v1/projects/{projectId}/import` brings the newer versions of a copy of the
  same project. Nothing that is already there changes, and what was deleted there
  stays deleted. A branch moves forward along its own history only when it has no
  rule and the person importing may approve and commit alone. Otherwise the versions
  wait on `<branch>-imported` for a pull request. An app never moves a branch.
- Saved versions name ids of the T3X they come from. `project_import_ids` keeps the
  local id for each, and `withLocalIds` exchanges them when a source is shown. The file
  carries the earlier ids too, so a project can move on, or come back.
- Earlier approvals are history. Their actor is stored as `imported:<name>`, which is
  never an account, a permission or a policy decision in this T3X. No commit can rest
  on one.
