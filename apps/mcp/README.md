# @t3x-dev/mcp

T3X MCP server for AI agents.

This package runs `@t3x-dev/mcp-lib` over stdio or Streamable HTTP.

## Preview status

The MCP server is a preview/internal surface. It is not part of the current
public alpha package surface; the public alpha packages are
`@t3x-dev/local`, `@t3x-dev/yops`, `@t3x-dev/transition`, and
`@t3x-dev/yschema`.

## Current Surface

The current MCP server exposes two protocol surfaces:

- `Tools`
- `Resources`

### Tools

Every tool goes through the T3X API. Without further settings, stdio offers the same
tools as an app that a person connects in the Web. `T3X_MCP_CAPABILITIES` chooses
other [capabilities](#business-capability-configuration).

Read, edit and commit:

- `t3x_read`
- `t3x_query`
- `t3x_extract`, with `sources:write`
- `t3x_edit`
- `t3x_commit`
- `t3x_resolve_repository`
- `t3x_committed_state`
- `t3x_open_workspace`

Start with `t3x_read`. It takes the `owner/name` address and returns small parts:
the values of a branch, what its Schema asks of them, a search in them, the history, what one commit or branch
changed, and a search in the files that people added. A part that is too large comes
back as an outline with paths to open next.

Use `t3x_resolve_repository` with an `owner/repo` address and explicit branch
name. It returns the canonical path, project ID, ref, and a `null` head for an
empty branch. Pass a non-null head to `t3x_committed_state` to read the full
value or export exact YAML or JSON. Its `schema_binding` action reports
`bound`, `unbound`, or `unknown` from historical Commit evidence.
Use `t3x_query` for history and `t3x_diff` to compare two exact Commits.
Two repository SemanticContent documents produce a tree and relation diff.
Other YOps document pairs produce `kind: "document"` with added, removed and modified
values addressed by JSON Pointer. Array positions are compared by index.

Use `t3x_open_workspace` with the project, explicit branch, expected head and
request ID. It opens the caller's private Workspace and reports its basis
separately from the current branch head. Use `t3x_query` with
`target=workspace_activity` and an optional JSON Pointer `path` to inspect
the saved Draft before using `t3x_edit mode=draft` or its reconciliation modes.
Every `t3x_edit mode=draft` call needs `source.quote`: the exact words that led to
the edit, copied from the person's message, a web page or a file. Without it the
tool asks the AI again and saves nothing. Only a person can mark a source as
verified, in T3X. A verified source then satisfies a schema that requires one.
Opening an empty Workspace previously saved by Web starts Draft activity in
place. An existing Draft keeps its edits and pinned basis. If legacy edits
require import, let the owner review them in T3X before retrying.

Use `t3x_propose_change` to do all of this in one call when a person settles or
changes something. It takes the `owner/name` address, a request ID, YOps and the
person's exact words. It needs the `workspace:write` and `transitions:prepare`
capabilities; the connected app is then told to use it without being asked. A
reason is optional. For a value from a file or a web page, send `file` or `url` and
quote the exact words; T3X refuses words that are not there. If the Draft holds the person's own unfinished edits, the
call saves nothing and asks first. To retry, send the same request ID and values.

An app that was connected with commit access works on a branch, never straight
on main. The first
change names it in `new_branch`, later ones send it as `ref`, and T3X commits
each change there. The result says `committed`. It says `needs_decision`, with
the reason and a link, when a person has to commit. It says `check_failed` when
a value does not fit the Schema: `failed_checks` names each place and problem,
and the app corrects it on the same branch.

With `commit` and `decision:accept`, more tools do the rest of the work, in the
words of GitHub:

- `t3x_create_repository` creates a private project in the person's account, empty
  or as a copy of a public one (`copy_of`). The app needs access to all projects
  for it. The first version of an empty project goes to `main` itself. A person
  makes a project public.
- `t3x_issue` raises, answers, closes and reopens an issue. Everyone who reads a
  project can write in its issues, and so can their app.
- `t3x_create_pull_request` opens the pull request and runs its checks.
- `t3x_read_pull_request` reads changes, checks and open comments, with a
  `version` for exactly what was read.
- `t3x_merge_pull_request` merges that version and refuses anything newer. Ticking
  **Reviewed** or running the same checks again keeps the version.
- `t3x_update_pull_request` comments, resolves a comment, changes the title or
  description, closes, reopens, and deletes the branch of a finished pull
  request. T3X keeps a branch with commits that are on no other branch.

T3X shows who wrote each of them, such as “Codex for @dana”. What an app writes
in a comment is never given to an app as a request.

**Public projects of other people.** `t3x_public` finds and reads them. An app
with access to all projects can do there what its person can do as a visitor:
write issues and comments where the owner takes them from everyone, and send a
pull request from a copy, with `to_original` in `t3x_create_pull_request`. The
owner decides.

**Fewer tools to choose from.** An app that has the whole path no longer sees the
single steps behind it, such as `propose_transition`, `t3x_draft_review` and
`commit_transition`. They still answer a script that calls them by name, and they
are listed when a server enables only some of the capabilities.

**Access renews by itself.** An app gets an access token of up to 30 days and a
refresh token that works once. It can renew until the time that the person chose
is over: 1, 7 or 30 days, or 6 months. T3X checks the connection at every
request, so disconnecting stops both tokens at once. A refresh token that comes
back long after it was used ends the connection.

In a new chat, `t3x_context` with `repository` lists the open pull requests with
their number, title and branch.

The app asks the person before it opens a pull request and before it merges,
unless they already asked for it. An owner or administrator can turn off
**AI apps may merge** in the repository Settings. A person then merges. A
comment is never a yes to a merge.

Compare and manage:

- `t3x_diff`
- `t3x_admin`, with `repositories:create`, `branches:create` or `sources:write`

Transition:

- `propose_transition`
- `inspect_transition`
- `verify_transition`
- `attach_statement`, with `transitions:attach`
- `decide_transition`
- `commit_transition`
- `t3x_draft_review`
- `t3x_commit_result`

These tools expose task-oriented transition views. It does not
accept caller-written actors, policy facts, workspace projection facts, or other
trust-chain metadata. Decision and Commit operations go through the API,
so authority, review preconditions, and ref CAS remain server-owned.

#### Transition surface map

The Transition tools intentionally mirror the CLI/API lifecycle without
turning protocol nouns into separate product models:

| Lifecycle step | MCP tool | API client method | Boundary rule |
| --- | --- | --- | --- |
| Prepare saved Draft Review | `t3x_draft_review` | `workspaces.authoring.prepareReview` | exact Draft revisions and base ref head |
| Read fixed Review | `t3x_draft_review` | `workspaces.getReviewSnapshot` | project, owned Workspace and snapshot ID |
| Prepare Proposal | `propose_transition` | `proposeTransition` | caller sends only a closed task request |
| Inspect review state | `inspect_transition` | `inspectTransition` | read-only, project-scoped Transition view |
| Verify | `verify_transition` | `verifyTransition` | Replay and external checks stay server-owned |
| Add external evidence | `attach_statement` | `attachTransitionStatement` | caller sends predicate content and subject roles only |
| Decide | `decide_transition` | `decideTransition` | caller copies the latest immutable review precondition |
| Commit | `commit_transition` | `commitTransition` | caller supplies `decision_digest` and exact `expected_head` |
| Read committed result | `t3x_commit_result` | `getCommitForTransition`, `inspectTransition`, branch and Workspace reads | fixed Commit plus separately read current branch and authorized Workspace |

`propose_transition` accepts the same closed request kinds as the API:

- `structured_yops`
  - either a non-empty `operations` array, or a server-owned
    `extraction_candidate_id`
- `exact_source_import`
  - an exact-source `artifact` selector and `root` material selector
- `exact_source_edit`
  - an exact-source `artifact` selector and `replace_scalar` operations
- `exact_source_revert`
  - a CommitV2 `commit_id` from the server's Transition graph

Anything that would assert trust-chain facts locally is intentionally absent
from the MCP schema: actor, policy, issuer, workspace projection, observed
Statement set, and ref head are all resolved or checked at the API boundary.

### Business capability configuration

Set `T3X_MCP_CAPABILITIES` to choose what the server offers. When it is unset,
stdio and OAuth-enabled HTTP use the managed repository profile. Bearer-only HTTP
requires an explicit list.

Supply an API URL and a credential for the target deployment. With a credential,
each tool or resource read first checks it through the API. The API authorizes the
selected project, Workspace, operation, and ref policy separately. A capability
never grants API authority. Without a credential, stdio can work with a local T3X
that has sign-in turned off; the API decides what it answers.

`read-only` is a shorthand for `context,repositories,state`. Use it alone for
a read-only profile. An explicit comma-separated list can enable additional
capabilities:

| Capability | Exposed operations |
| --- | --- |
| `context` | Current credential context |
| `repositories` | Repository and branch lookup, project resource |
| `repositories:create`, `branches:create` | Independently enable personal repository creation or branch creation. `repositories:write` continues to enable both. |
| `state` | Commit history, exact State read, Schema binding, export, diff, Commit resource |
| `workspace` | Workspace and Draft reads, Workspace resource |
| `workspace:write` | Open, edit, initialize, and reconcile a Workspace |
| `workspace:candidates:write` | Publish an existing governed generation candidate to its Draft |
| `schemas` | List, read, and validate against releases; read and preview saved Schema candidates; preview Content preparation |
| `schemas:candidates:write` | Save a Schema definition candidate in its Workspace |
| `schemas:write` | Exact Schema Draft action |
| `sources` | Source, evidence, and pin reads, exact excerpts, exact-source artifact selectors, and available models |
| `sources:write` | Extract a candidate, create or delete a pin |
| `sources:ingest` | Create a Source Thread, append machine-origin text, upload an attachment, and recover the request receipt |
| `sources:generate` | Generate a governed candidate from exact authorized Sources at a saved Workspace revision |
| `runs`, `runs:trigger` | Independently enable reading saved Commit YSchema Runs or starting a Run |
| `state:presentation:revise` | Commit a complete author presentation on a ref at an expected head |
| `pages:propose` | Offer a design for the shared page that a person approves in Share |
| `state:restore` | Restore historical structured Content to a fresh owned Draft |
| `transitions` | Inspect Transition, read fixed Review or Commit result, Transition resource |
| `transitions:prepare` | Prepare an explicit proposal or a saved Draft Review |
| `transitions:verify` | Run Transition verification |
| `transitions:attach` | Attach Transition evidence |
| `decision:accept`, `decision:override` | Enable each Decision outcome independently |
| `commit` | Commit through `commit_transition` or `t3x_commit` |

Discovery shows the enabled values for multi-action tools. Calls and resource
URIs are checked against the same allowlist. Branch reads
never create a missing branch.

### Source Context

Use `t3x_source_context` to page the existing project material list with
`materials`, then read one exact text range with `material_excerpt`. Use
`t3x_query` with `source_evidence` to find immutable turn hashes, and
`turn_excerpt` to quote an original user turn. Excerpts return the source
URI, SHA-256 digest of its exact text, and inclusive start and exclusive end
UTF-16 offsets. Pass `expected_digest` to pin a later request to that text.
For parsed materials, the import's `content_hash` identifies the imported
source and the resource digest identifies the returned text. The `models`
action reads the server catalog and reports available generation models.

Enable `sources:ingest` with a project-bound Agent credential that has project
edit access. Use `t3x_ingest_source` with a stable `request_id` for
`create_thread`, `append_turn`, or `upload_material`. Appends require the
expected parent turn hash, or `null` on an empty thread. Attachments use
canonical base64 for up to 5 MiB of decoded bytes and return the submitted
bytes digest and the stored material hash. The API records the ingestion
actor and retains the material's existing creator on duplicate bytes.

After an interrupted request, use the `receipt` action with the original
request ID before retrying. An exact retry returns the stored receipt,
including after later turns or archival. A different payload under the
same ID returns a conflict. Agent-ingested text and newly created attachments
carry machine origin and are excluded from original human Source evidence.

Use `t3x_generate_proposal` with the saved Workspace revision, a stable
`request_id`, and exact material IDs or original user turn hashes. The
server resolves the selected provider and model. Keep the returned
`transition_id` for the separate `t3x_publish_candidate` action, then
prepare and read a fixed Review through `t3x_draft_review`.

Use `t3x_source_artifact` before an exact-source Proposal. For import, select
the root path, root material ID, and any resource paths and material IDs.
For scalar edit, the tool reads the saved artifact selector, and the caller
provides `replace_scalar` operations for supported plain string scalars.
For revert, the tool reads the exact branch head of the Workspace, and the
API derives the reverse Effect.
Pass the returned `proposal` plus a stable `request_id` to
`propose_transition`. The API checks the saved revision, Source eligibility,
and the ref when proposing.

File entries report the Material `content_hash` and the SHA-256 digest of
the stored UTF-8 text. During import, supply an `expected_digest` computed
from input bytes to verify preservation against the original file. The
tool rejects duplicate paths, mismatched digests, and text whose digest
differs from the material hash. For parsed attachments such as CSV, use
`t3x_source_context` to read the stored representation and its text digest.

### Commit validation

Use `t3x_commit_validation` with `action=run`, a project ID, an exact
CommitV2 `commit_hash`, and the canonical `schema_name` and `schema_version`
of a Schema supported by the Commit YSchema API. The response records the
validated Commit, Schema digest, status, findings, and source provenance
when available. The digest identifies the definition used for this Run.
Use `action=read` with the same project ID and returned `run_id` to retrieve
the saved result after newer Commits or Runs exist. Each successful trigger
creates a new Run. The API requires project edit access to trigger and
project read access to retrieve a saved result.

### Restore historical Content

Enable `state:restore` and call `t3x_restore_content` with the project,
Workspace, source Commit digest, request ID, expected Workspace revision and
expected ref head. Open and initialize an owned authoring Workspace at the
target head first. Its composition revision must be zero for a new restore.
A successful Commit also renews the Workspace with a fresh Draft.
The source must be a verified Commit in the same project with a supported
YOps mapping document. The API requires project edit and proposal authority.

The result includes the source Commit and State digests, the effective Schema
hash and validation issues. Inspect the Draft diff, resolve issues in the
Draft, then prepare a fixed Review, decide and commit using the normal tools.
An identical request recovers the original action within the same Draft.

### State presentations

Use `t3x_read_state_presentation` under `state` or `read-only` with
`project_id`, `commit_digest` and `state_digest`. An optional
`presentation_digest` pins the author document. A Commit without an author
document returns `presentation: null`.

Enable `state:presentation:revise` for `t3x_revise_state_presentation`. Supply
`project_id`, `ref`, `expected_head` and the full `presentation` document.
The API checks project edit access and ref authority. Success advances the
ref to a new Commit with the same State digest. A presentation revision records
its exact parent so historical Schema reads and fresh Workspaces can recover the
parent’s verified binding. An ordinary presentation attachment or an older
revision without that record supplies no binding evidence. After a lost response, read
the ref and its presentation before deciding whether to submit another revision.

### Repository, candidate, and Schema operations

- With `t3x_admin`, use a human credential for `create_project`. For
  `create_branch`, pass the exact `head_commit_hash` in API mode when
  inheriting an older Commit. Read the resulting owned Workspace from
  `t3x_query` using its exact ID.
- With `t3x_publish_candidate`, use the governed `transition_id` from
  Draft activity and keep its `request_id` for retries. If an action needs
  generated-deletion confirmation, open the same Workspace in signed-in Web,
  confirm the exact action in Draft activity, and prepare a fresh Review.
- Use `t3x_schema_registry` to select a release by canonical name, version
  and artifact digest. Supply Content relative to the Schema root for a
  structural check. A Commit binding supplies a separate definition digest
  that can be passed as `schema_hash`. Definitions unavailable through the
  authorized release registry may still have an exact historical binding.
- Use `t3x_schema_candidate` to preview the editing Base, save with the
  candidate revision and retry key, and read back the saved candidate.
  Send `actions`, such as adding a value or renaming a field, and T3X does them
  on the saved candidate or the bound Schema. These are the actions of
  `@t3x-dev/yschema/edit`, the same ones that the Schema page uses.
  Preview that exact candidate to obtain `reviewHash`, then use
  `t3x_schema_preparation` to inspect the impact and proposed Content
  changes at the exact Draft revision. Open the same Workspace in signed-in
  Web to review and adopt the candidate, then use `t3x_draft_review` to
  prepare a fixed Review.

### Authenticated core qualification

Build the current checkout and check a running authenticated API before
qualification. Use a test credential. The optional tool names are checked
against the selected profile, which defaults to `read-only` and must expose
`t3x_context`. Set `T3X_API_URL` and `T3X_API_KEY` in the environment.

```bash
pnpm exec turbo run build --filter=@t3x-dev/mcp
node tools/mcp-preflight.mjs t3x_resolve_repository
```

The preflight reads credential context and tool definitions over stdio. Follow
the [operability standard](docs/operability.md#qualification-prerequisites-and-coverage)
to check the effective database, fixture configuration, and scenario dependencies.

Use the qualification coordinator to review the phase plan or explicitly run
any selection. An empty phase selection after `--run` runs all planned phases.

```bash
node tools/mcp-qualification.mjs --plan
node tools/mcp-qualification.mjs --run api web
```

The coordinator builds the checkout, uses a fresh authenticated embedded
database for each phase, and writes `qualification.json` with individual
scenario outcomes and evidence paths. The report identifies fixture-backed
dependencies. A skipped or empty phase cannot qualify its scenarios.
Every merge to `dev` runs all phases in the full-stack qualification workflow.

Open the [qualification workbench](../../tools/mcp-workbench/index.html) in a
browser and select the complete report folder. It reads the phase outcomes and
sanitized MCP diagnostics locally. The overview supports a copyable summary,
and each phase shows the recorded call and API request IDs when available.

Issue an Agent credential in Web Settings → API Tokens for an explicit
project. The form defaults to seven days and lets you select Decision and
Commit scopes independently. For human confirmation, sign in to Web and open
the exact Review snapshot; the Agent keeps its own credential.

Run each core phase on its own fresh stack:

```bash
node tools/mcp-qualification.mjs --run api web
node tools/mcp-qualification.mjs --run restore presentation
```

The API phase uses API-issued fixture credentials. The Web phase issues and
revokes the Agent credential through Web and confirms a fixed Review in the
signed-in Web session. Machine Decision uses a fixture ref with an explicit
test policy. The restore and presentation phases verify historical Content
restore and presentation revisions independently.

Select other phases by their names in the plan:

```bash
node tools/mcp-qualification.mjs --run repositories workspace-candidate schema-authoring
node tools/mcp-qualification.mjs --run source-context source-ingestion proposal-generation source-artifact
node tools/mcp-qualification.mjs --run commit-validation
node tools/mcp-qualification.mjs --run write-recovery workspace-reconciliation transition-authority transition-statement
node tools/mcp-qualification.mjs --run journey
```

Proposal Generation and the Web-authorized journey use a deterministic
OpenAI-compatible server on loopback. The journey follows a Source-backed change
through a fixed Web Review, exact Commit read-back, and a portable artifact.
The exact-source phase verifies byte preservation and parsed attachment
reads. Commit validation checks persisted findings and separate read and
trigger permissions. The Statement phase uses an isolated API instance with one explicitly allowed fixture predicate.
The report identifies these dependencies for each phase.

### Resources

The server currently exposes these resource templates:

- `t3x://projects/{project_id}`
- `t3x://projects/{project_id}/commits/{commit_digest}`
- `t3x://projects/{project_id}/transitions/{transition_id}`
- `t3x://projects/{project_id}/workspaces/{workspace_id}`
- `t3x://source-threads/{source_thread_id}`

`t3x://conversations/{conversation_id}` remains a compatibility alias for the
source-thread resource.

## Installation

After this package is promoted and published, it can be added to a stdio MCP
host with the package binary.

```json
{
  "mcpServers": {
    "t3x": {
      "command": "npx",
      "args": ["@t3x-dev/mcp"],
      "env": {
        "T3X_API_URL": "http://localhost:8000/api"
      }
    }
  }
}
```

For local stdio development, the root `.mcp.json` launches the built entry point
through `tools/mcp-codex-wrapper.mjs`. It follows the same
persisted Workspace path as CLI and WebUI.

## Runtime Model

- `stdio` (default) runs as a subprocess of a local MCP client.
- `http` runs as a standalone service and accepts Streamable HTTP requests at
  `/mcp`. The operator can select
  an explicit business capability allowlist or enable the managed OAuth profile.

### Connection to T3X

- The server talks to the T3X API via `T3X_API_URL`. It never opens a database.
- In stdio mode it uses `T3X_API_KEY` or the shared `~/.t3x/config.json` key when
  present.
- In HTTP mode it uses the request's `Authorization: Bearer <token>` header.

### Streamable HTTP

From the repository root, build the service and start it on loopback against
an authentication-enabled T3X API.

```bash
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@t3x-dev/mcp
T3X_TRANSPORT=http \
  T3X_API_URL=http://127.0.0.1:8000/api \
  T3X_MCP_CAPABILITIES=read-only \
  node apps/mcp/dist/index.js
```

Connect a Streamable HTTP client to `http://127.0.0.1:3001/mcp` and configure
it to send `Authorization: Bearer <token>` on every MCP request. Issue the
token from the Web Settings → API Tokens page on the same T3X deployment. For
a single repository, use a project-bound Agent token with the required scopes.

The server validates each request's credential with the T3X API and uses that
credential for the operation. The API enforces the caller's access. The endpoint
uses stateless JSON responses over `POST`, with no MCP session ID or SSE stream.
Authenticated `GET` and `DELETE` requests to `/mcp` receive `405`. [Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#streamable-http)

#### Repository delegation with OAuth

Configure these values on both the API and the MCP service. The Web server
connects to that API through `T3X_API_URL`.

| Variable | Value |
| --- | --- |
| `T3X_MCP_RESOURCE_URL` | Canonical MCP resource, such as `https://mcp.example.com/mcp`. Use the same URL in the client and in `T3X_MCP_PUBLIC_URL` if set. |
| `T3X_WEB_URL` | Set on the API: Web origin for the Review links it returns. Defaults to `T3X_MCP_OAUTH_ISSUER`; without either, `t3x_draft_review` returns the page path alone. |
| `T3X_MCP_OAUTH_ISSUER` | Public Web origin serving the authorization page and discovery, such as `https://t3x.example.com`. HTTP loopback is supported for local development. |
| `T3X_MCP_OAUTH_SECRET` | A shared 32-byte random key encoded as base64url, stored in the deployment secret manager. Rotating the key invalidates previously issued OAuth access tokens. |

On the API, register the host in `T3X_MCP_OAUTH_CLIENTS`. Each JSON array
entry supplies its public client ID, display name and exact accepted callback
URLs. For example, a host with the indicated HTTPS callback can register
`[{"client_id":"editorial-agent","client_name":"Editorial Agent","redirect_uris":["https://agent.example.com/oauth/callback"]}]`.
Use the callback supplied by the actual host. A client can also register
`connection_start_uri` for its connection settings. Web opens this address
with an opaque `preselection` reference. The host starts a fresh OAuth request
and returns the reference to T3X. Without a start URI the user opens the host
and explicitly selects the saved repository on the consent page.

##### Connecting ChatGPT and Codex

In **Settings → Connect an Agent**, copy the server URL into the host's MCP
settings and select OAuth. With a predefined public client, use the ID shown
under **Advanced OAuth settings** and PKCE without a client secret. For a
read-only test, request `repository:read` and confirm the project and **Read**
in T3X. A display name or a local server alias does not identify the OAuth client.

To enable automatic client selection, the API operator can pin reviewed public
[client metadata](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization/client-registration)
in `T3X_MCP_OAUTH_CLIENTS`. Merge these entries into the existing array, keeping
other hosts and any predefined IDs. Check the [Codex document](https://chatgpt.com/oauth/codex/client.json)
and [ChatGPT document](https://chatgpt.com/oauth/client.json) before deployment
and refresh the entries when the hosts change their metadata.

```json
[
  {
    "cimd": true,
    "client_id": "https://chatgpt.com/oauth/codex/client.json",
    "client_name": "Codex",
    "application_type": "native",
    "redirect_uris": ["http://127.0.0.1/callback", "http://localhost/callback"],
    "token_endpoint_auth_method": "none"
  },
  {
    "cimd": true,
    "client_id": "https://chatgpt.com/oauth/client.json",
    "client_name": "ChatGPT",
    "redirect_uris": ["https://chatgpt.com/connector_platform_oauth_redirect"],
    "token_endpoint_auth_methods_supported": ["none", "private_key_jwt"]
  }
]
```

The issuer advertises `client_id_metadata_document_supported` only with a
valid pinned entry. It accepts registered IDs only, never downloads a URL
from a login request and supports public token exchange (`none`) with S256
PKCE. It does not implement signed client assertions or open dynamic
registration. Only a native client with a portless HTTP loopback callback
can supply a port at login. The code is bound to the actual callback including
that port. Web callbacks and fixed ports must match exactly.

For Codex CLI, run `codex mcp add t3x-remote --url https://mcp.example.com/mcp`
with the deployment URL. If already added, run `codex mcp login t3x-remote`
using the saved server name. Keep the process running through the browser
return. If it exits, start a new login. When a client requests multiple
repository scopes, the broadest sets a ceiling. T3X defaults to
**Write** for State, Schema and Review, up to that ceiling. Confirm the granted access in `t3x_context`
and disconnect the test app under **Connected apps** when finished.

##### Checking the connection

Connect the registered client to the canonical MCP URL. A request without a
credential returns a Bearer challenge pointing to
`/.well-known/oauth-protected-resource/mcp`. This document identifies the Web
issuer, the resource audience and the enabled tool groups in
`t3x_capabilities`. The host discovers the authorization endpoint and starts
an authorization code flow with PKCE. After confirmation it exchanges the code
for an MCP access token. A host that supports task resumption can then resume
the original chat. MCP checks the token's
audience and expiry, then authenticates its repository credential against the
configured API on every request. Existing pre-issued Bearer tokens continue to
use their existing credential path. [MCP authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)

A chat host keeps its conversation and pending instruction under its OAuth
`state`. It can add `repository=owner/name` and `branch=main` to the
authorization request when the task identifies a target. Omit `repository`
to let the person choose in T3X. Omit both `repository` and `branch` to
also offer all projects or several. `t3x_context` then returns no project:
list the projects with `t3x_query target=projects` and pass `project_id` in
each call. Keep the instruction in the host and omit
task text from authorization URLs and diagnostics. On return,
the host validates the issuer and state, completes PKCE and calls
`t3x_context` to confirm the granted project before resuming that task.
Reuse a sufficient unexpired credential only for its verified account and
target. Web consent and successful code exchange are separate from the host
storing a token or resuming a chat. Configure reverse proxies, access logs
and tracing to record only route paths for Web login, consent, client launch
and OAuth callbacks. Omit query strings, Referer headers, authorization
headers and token exchange bodies at every hop. [Authorization coordination](docs/authorization-coordination.md)

With OAuth enabled, leaving `T3X_MCP_CAPABILITIES` unset selects the managed
profile for reading repositories, editing Drafts, working with Sources,
checking changes, preparing fixed Reviews, deciding eligible changes and
committing. Overrides and deployments require their own operator opt-in.
A deployment that explicitly sets `T3X_MCP_CAPABILITIES=read-only` continues
to serve reading tools only.

For hosted setup, see [MCP service deployment](../../docs/deployment.md#mcp-service).

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `T3X_MCP_CAPABILITIES` | Comma-separated business capabilities. Required in Bearer-only HTTP mode. | Managed repository profile |
| `T3X_TRANSPORT` | `stdio` or `http` (Streamable HTTP) | `stdio` |
| `T3X_API_URL` | Base API URL. Required explicitly in HTTP mode. | `http://localhost:8000/api` in stdio mode |
| `T3X_API_KEY` | Optional API key for stdio | unset |
| `HOST` | HTTP listener bind address | `127.0.0.1` |
| `PORT` | HTTP listener port | `3001` |
| `T3X_MCP_PUBLIC_URL` | External HTTPS endpoint ending in `/mcp`. Sets the accepted request host and origin. | Unset, allowing loopback clients |

## Example Workflow

```text
Repository workflow (add `sources:write` for t3x_extract)

1. t3x_query({ target: "source_evidence", project_id, id: source_thread_id })
                                                           -> exact immutable turn hashes
2. t3x_extract({ project_id, workspace_id, source_thread_id, turn_hashes })
                                                           -> extraction_candidate_id
3. propose_transition({ project_id, workspace_id, extraction_candidate_id, request_id })
                                                           -> transition_id
4. inspect_transition({ project_id, transition_id })      -> immutable review view
5. verify_transition({ project_id, transition_id, request_id })
6. decide_transition({ project_id, transition_id, request_id, outcome, precondition })
7. commit_transition({ project_id, transition_id, request_id, decision_digest, expected_head })
                                                           -> CommitV2 digest

Merge

1. Compare the commits with t3x_diff.
2. Open a pull request in the repository and review the exact branch heads before merging.

Historical YOps remain available only through the project-scoped archived
evidence read model. They are audit material, not a competing mutation path.
```

## Build

```bash
pnpm build:core
pnpm --filter @t3x-dev/mcp-lib build
pnpm --filter @t3x-dev/mcp build
```

## Development

```bash
pnpm --filter @t3x-dev/mcp dev
```
