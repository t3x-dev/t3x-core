# WebUI Architecture

## Scope and status

This document owns frontend module responsibilities and links to the system
contracts WebUI consumes. Its scope includes browser UI and WebUI's Next.js
transport bridge. It does not redefine application authority or the protocol.

The inherited system boundaries and the frontend contracts A-01 through A-05
are normative. The source, navigation, and transport sections describe the
current implementation. The contracts define the target behavior for changes
and reviews. Conformance requires verification, and broad rewrites require
separate authorization.

Current behavior must be checked against these contracts and the
[business contracts](business.md). Keep [implementation gap summaries](#current-implementation-gaps)
separate from the rules; existing code is evidence, not an exception to the rule.

## Owning references

| Source | What it owns |
| --- | --- |
| [Repository guide](../../../AGENTS.md#transition-spine) | Protocol, application and product-projection boundaries |
| [Application convergence](../../../docs/architecture/transition-application-convergence.md#one-authority-boundary) | One authoritative mutation path and historical compatibility limits |
| [Reliable Workspace](../../../docs/architecture/reliable-workspace-gate-1.md#frozen-behavior) | Workspace identity, guarded writes, concurrency and reconciliation |
| [Biome configuration](../../../biome.json) | Existing static import restrictions |
| [Import-boundary tests](../src/__tests__/boundaries/import-boundaries.test.ts) | Dependency checks, literal fetch checks and app-layer exceptions |

System-owned requirements remain in their owning documents. Changing a frozen
architecture decision follows the repository's owning Issue process. A WebUI
document cannot authorize an alternative writer, permission evaluator or
protocol lifecycle.

## Established boundaries

The existing WebUI convention has four layers. The layer names describe
responsibilities; they do not require every call to traverse all four layers.

| Layer | Location | Responsibility and retained dependency rules |
| --- | --- | --- |
| L1: infrastructure | `src/infrastructure/` | Adapt external APIs and transport. Do not import queries, commands, stores, hooks or components. |
| L2: domain | `src/domain/` | Pure calculations and projections. No React or I/O; do not depend on infrastructure or the composition/view layers. |
| L3: composition | `src/queries/`, `src/commands/` | Organize reads and writes respectively. Neither imports hooks, stores or components; return results to callers. |
| L3: composition | `src/hooks/` | Coordinate reads, commands, domain calculations and state updates. Do not import components, including component-owned shared types. |
| L3: composition | `src/store/` | Passive shared state and setters. Do not import queries, commands or infrastructure; asynchronous I/O belongs in composition hooks. |
| L4: view | `src/components/` | Render and handle interaction through hooks and pure helpers. Do not import queries, commands or infrastructure directly. |

These responsibilities come from the previous WebUI README and the existing
Biome restrictions. Hooks can use infrastructure adapters directly; introducing
a query or command wrapper for every request is not an established requirement.
The placement and reuse rules for commands and mixed helpers are defined in
[A-04](#a-04-module-responsibilities-and-exceptions).

Product UI consumes application projections. The application owns authorization,
idempotency and authoritative writes; browser state, client-side validation and
button availability do not replace those checks. Domain helpers may calculate a
preview without gaining authority to mutate persisted history.

### Next.js boundary

`src/app/` composes routes and pages. The product HTTP bridge is the catch-all
route in `src/app/api/` and its implementation in `src/server/`. The boundary
test explicitly allows server transport fetches and maintains an allowlist for
other existing page-level data access.

Keep browser modules separate from server credentials and server-only adapters.
The page gate in `src/proxy.ts` uses session cookie presence for navigation.
The HTTP bridge forwards session credentials upstream. Workspace authorization
and command rules remain with the application.

## Source map

This map describes the current directory structure, not a relocation plan.
The dependency restrictions above apply independently of whether all existing
implementations fulfill their intended responsibility.

| Location under `apps/web/` | Purpose |
| --- | --- |
| `src/app/` | Next.js routes, page composition and API route handlers |
| `src/components/` | Product surfaces, shared interaction and UI primitives |
| `src/hooks/` | React-bound workflow and data coordination |
| `src/store/` | Zustand state containers |
| `src/queries/`, `src/commands/` | Read and write use cases |
| `src/domain/` | Pure calculations, comparisons and display projections |
| `src/infrastructure/` | API adapters, browser transport helpers and a server-only development database adapter |
| `src/server/` | WebUI server-side transport implementation |
| `src/proxy.ts` | Page session gate and redirects |
| `src/types/`, `src/data/` | Shared types and static data |
| `src/utils/`, `src/styles/` | Supporting helpers and styling |
| `src/__tests__/` | Unit, component, hook and boundary tests |
| `e2e/` | Browser and workflow test suites |
| `public/`, `scripts/` | Static runtime assets and development tooling |

Wire contracts are owned by [the API client](../../../packages/api-client/src/)
and the API's route schemas. `src/types/api.ts` is a re-export surface, not a
second wire-contract owner. Adapter exports, shared store shapes and domain
function signatures have callers: inspect them before changing an interface.

Types, data and utility directories do not create an additional authority layer;
[A-04](#a-04-module-responsibilities-and-exceptions) governs their responsibilities.

<a id="repository-navigation-and-browser-titles"></a>

## WebUI navigation and addresses

The [URL and navigation rules](#url-and-navigation-rules) define the target for
new and changed WebUI links. This section records the current entry points.

- Repository navigation uses the resolved `/{owner}/{repo}` address when
  available. The [repository location helper](../src/domain/project/repositoryLocation.ts)
  converts supported legacy `tab` queries at the repository root. An explicit
  section such as `/schemas` takes precedence over a conflicting `tab` query.
  State, Schema, Workspace, branch-filtered History, and branch-context Diff
  or source links use `/branches/{branch}` after the repository address.
  Default-branch State is the exception: a terminal `/branches/main`
  normalizes to the repository root, retaining view queries and fragments.
  Non-default State and all branch subpages retain their branch segment.
  Encode the whole branch name as one segment, including embedded slashes.
  The path wins over a conflicting legacy `branch` query. The repository
  short address selects `main`, the current creation default; there is no
  configurable default-branch field. Unknown branches show an unavailable
  result before mounting a branch page, without falling back to `main`.
  Run and Pull request lists remain repository-wide and drop their former
  branch navigation context; they do not provide branch filtering.
  [Repository Addresses](../../../docs/repository-addresses.md#web-compatibility)
  owns address resolution and compatibility. Fixed Review links follow
  [A-02](#a-02-read-refresh-and-invalidation) for snapshot identity.
- The [repository shell](../src/components/project/ProjectShell.tsx) sets the
  browser title from the resolved repository and the selected section or object.
  Explore uses route metadata for Discover, Browse and named Schema releases.
- Repository Settings links use the plain Settings path. Same-tab navigation
  keeps the source on the Settings history entry so the return link can restore
  it after a refresh. A direct visit or a new tab defaults to the repository
  home. Old Settings links can supply `returnTo`. Opening the link consumes the
  parameter and accepts a supported view of the same repository or the main
  repository directory.
  Settings section navigation uses a fragment such as `#autopilot` and restores
  the addressed section when a direct link loads.
- Run lists keep their older-record cursor in the browser history entry.
  Legacy list links consume `cursor` after restoring that entry. A newly opened
  list starts at the newest records for its filters. A Run detail opened from an
  older page can return to that entry in the same tab.
- The short `/schemas` entry selects `main`. A legacy Schema or Workspace
  link that names a Workspace without a branch first reads that Workspace
  and uses its target branch. Background refreshes keep the selected
  Workspace for the open editor. Opening Schema only reads data; if its
  branch has no persisted Workspace, **Start editing schema** creates that
  branch's Draft through the existing write flow. Failure exposes an explicit
  retry. Other branches are not initialized by this action.
- Explore links to an exact public Schema release by canonical name and
  version, for example `/explore/schemas/t3x/weekly-goals/1.0.0`. The server
  checks the stored content hash. Old public links with a hash are replaced
  only after that exact release is verified. Project-scoped links keep their
  existing access and hash checks.
- Discover and Browse use `/explore` and `/explore/browse` respectively.
  Legacy list links with `view=discover` or `view=browse` move to the matching
  address and preserve filters and fragments. Visitors and members share
  these addresses, public project introductions, and exact public Schema
  release links. Guest reads use the public Explore API projection. Repository
  State and project-scoped releases require their existing access checks.
  Public Project introduction and permission-based navigation follow the
  [Explore contract](explore.md#e-01-public-project-introduction-and-navigation).
- With authentication enabled, `/` sends visitors to Discover. A signed-in
  user continues to their personal namespace or its setup. An expired session
  on a public page resumes guest browsing. A protected destination requires
  sign-in and retains its local path and query for the return trip.
- Choosing **Sign in to use this schema** carries the exact release address
  through sign-in or registration. The user then chooses an editable
  repository and explicitly saves the release to Studio.

| Destination | Current address example |
| --- | --- |
| Browse Schema results | `/explore/browse?type=schemas` |
| State on the default branch | `/team/repo` |
| Schema on a named branch | `/team/repo/branches/feature%2Frelease/schemas` |
| History for one branch | `/team/repo/branches/main/history?q=fix` |
| History across branches | `/team/repo/history` |
| Workspace for an explicit branch | `/team/repo/branches/main/workspaces?workspaceMode=review&reviewPane=yaml` |
| [Workspace Shell](#workspace-shell-navigation) | `/team/repo/workspace-shell` or `/team/repo/branches/{branch}/workspace-shell` |
| State at an exact Commit | `/team/repo/commits/42` |
| History for the same Commit | `/team/repo/history/42` |
| Fixed Review | `/team/repo/reviews/17?reviewPane=yaml` |
| Run details | `/team/repo/checks/review-17`, `/team/repo/checks/validation-8`, `/team/repo/checks/schema-3`, or `/team/repo/checks/pr-12` |

The storage migration assigns numbers to historical objects and allocates
numbers for new objects in the write transaction. These numbers are scoped to
the repository and object kind. The Run view uses the same number for a Review
record and reuses the Pull request number for its current checks. Number
resolution is read-only and uses the same project read permission as the
underlying evidence. The existing readers verify the resolved exact object.

## Transport and local access

The current product HTTP path is:

```text
Browser adapter -> same-origin /api -> Next.js proxy -> standalone API
```

[The shared client](../src/infrastructure/sharedApiClient.ts) uses the Web
transport's timeout, retry and abort handling. The
[proxy route](../src/app/api/[...path]/route.ts) delegates to
[the server bridge](../src/server/browserApiProxy.ts), which resolves its upstream
from `T3X_API_URL`, defaulting to `http://localhost:8000`. Browser requests are
not direct requests to that upstream address. WebSocket rewriting is configured
separately in [next.config.ts](../next.config.ts).

The [development SQL route](../src/app/api/dev/sql/route.ts) uses the
[server-only database adapter](../src/infrastructure/db.ts) directly. It
requires development mode and `T3X_ENABLE_DEV_SQL=true`. This route is a
development tool outside the product HTTP bridge and mutation path.

The `/settings/access` capability manages the standalone API host's local shared
configuration and provides Test Access. For that host configuration, environment
values take precedence over the configuration file and built-in defaults; saving
the file does not override an active environment value. The owning implementation
is [local configuration](../../../packages/api/src/lib/local-config.ts).
This host capability does not select a principal's private Draft or change the
browser session boundary. Use the [deployment guide](../../../docs/deployment.md)
for deployment and authentication setup.

## Verification and maintenance

Use the [README check index](../README.md#checks) and the
[repository verification policy](../../../AGENTS.md#verification).
Biome restricts configured import patterns. The
[shell boundary check](../scripts/check-v2-boundaries.sh) counts selected alias
imports and literal `fetch` calls. The import-boundary test checks selected
layer aliases, literal `fetch` calls and the app-layer allowlist of file and
import pairs. Review dependency rules against the resolved module and operation
when a check does not cover them. Verify object identity, refresh behavior and
durable saves at the affected workflow.

Some source comments and the shell checker still refer to removed architecture
documents. This document replaces those missing prose references; repairing
source comments is separate from changing dependency rules. Do not infer an
unwritten exception from a stale comment or silently broaden a check's allowlist.

Follow the [writeback authorization rule](../AGENTS.md#changes-and-verification)
when updating the owning rule. Keep its identity, reason and verification
expectations together; update affected callers and checks during implementation.
Preserve frozen system contracts and use their owning Issue process for changes
outside frontend authority.

In WebUI contract documents, summarize only current implementation gaps that
affect how a rule is applied or verified. Keep these summaries separate from
the rules and remove them once conformance is verified. Keep reproduction
steps, verification results, repair plans and progress in the team's work records.

## Frontend contracts

### A-01: State ownership and sharing

The server owns persisted facts. Within one WebUI session, each selected
Workspace has one logical coordinator for its read projection and working copy.
This is a responsibility boundary, not a requirement for a global store,
singleton component or new cache dependency.

| State | Frontend owner | Sharing boundary |
| --- | --- | --- |
| Unapplied input | The active editor | Keep it local until Apply or an explicit discard. |
| Unsaved working copy | The Workspace editing session | Editors and previews of that working copy derive from the same saved baseline plus the same local changes. |
| Saved Draft projection | The Workspace data coordinator | Consumers of the selected revision share its content, effective Schema and basis; they do not reconstruct their own authoritative Draft. |
| Fixed Review projection | The exact review identity | Review views share that record's base/result and evidence, independently of the live Draft. |
| Committed State projection | The exact Commit/State identity | State readers derive from that version, independently of current Workspace edits. |
| Selection and layout | The view or relevant inspection context | Selection may change presentation, never the underlying authoritative document. |

Scope private projections and edit buffers by the authenticated session/principal,
project and explicit Workspace. Versioned reads also carry the relevant
revision and basis; Review and Commit reads use their own exact identities.
These are cache-isolation facts, not client-side authorization. Clear private
state on sign-out or principal change; never carry it into another identity.

Use component state for local input, a shared hook/context for a common lifetime,
and a scoped cache/store when consumers need independent lifetimes. Choose the
smallest existing mechanism that satisfies the required sharing. Derived values
have one calculation owner and are not independently editable copies. Distinct
browser tabs still reconcile through the server; local sharing does not create
a cross-principal or continuously shared Draft.

**Acceptance:** two views of one selected revision agree; local changes appear
in every working-copy view; identity/project/Workspace switches never expose
or apply another scope's data. Buffer lifetime follows [B-01](business.md#b-01-local-edits-and-save-meaning).

#### Selector preferences

Remember the last deliberate choice by default for every view selector,
including tabs, menus, segmented controls, filters, sorting and display
toggles. Reopening a page, dialog or tool should resume the user's way of
reading it. For example, choosing Structure in Browse content should survive
closing the tool, opening a different Draft and reloading the page.

- **Ownership.** The view that understands the choice owns its preference.
  Store a stable option ID in this browser for the current account. Share
  portable display choices across that account. Scope data-dependent choices
  to their namespace, project or Workspace and check them against the current
  options. Keep local unauthenticated usage separate from signed-in accounts.
- **Precedence.** Honor explicit addresses, field links, return positions and
  task handoffs first. Otherwise restore a valid preference, then use the
  normal default. Only a deliberate selection or reset updates the preference.
  Loading, an unavailable option, an automatic reveal and a temporary preview
  leave it intact. A storage failure must still allow selection. Preserve
  [shareable addresses](#url-and-navigation-rules).
- **Exceptions.** Step tabs and pagination embedded in a workflow follow
  that workflow's progress. Keep form values, edit buffers, write targets,
  credentials, free text and decisions with their existing owners. A
  preference cannot authorize an action, choose a substitute for a pinned
  version or resume a pending operation.
- **Verify.** Select a non-default option, close and reopen, then reload.
  Check an explicit destination followed by ordinary entry, a scope change,
  an unavailable option and a reset. Verify that an embedded workflow opens
  at its required step and no business operation runs during restoration.

#### Workspace Shell targets and lifetime

Within a workspace, identify a tool target by the task, object and any pinned
version. Comparisons include both versions in order. Chat references, tool
search and card links reuse the tab for the same target. Different ranges
open separately. Renaming or reordering tools must preserve those targets.
A menu can offer the latest version without changing an open comparison.
Show a missing or ambiguous reference as unavailable.

Keep unsent text and reading position with each conversation. Switching
conversations within a project leaves its tools open. Keep the target,
unapplied input and reading position with each tab across layout changes,
including hiding or focusing tools. Removing a picker entry leaves an open
result available. Check the tab being closed for pending input or an
unconfirmed layout preview, even when another tab is active. Cancelling
keeps the input.

All appearance controls on one preview page share the displayed layout and
the last applied layout. Only **Apply layout** changes the restore point.
Cancelling a trial restores that choice, including after several previews.
The [current shell surface](#workspace-shell-navigation) limits both values.

For live references, include the workspace, content epoch, baseline and
Content revision in a Draft target. A reset can restart revision numbering.
A fixed Review uses the exact snapshot ID. Keep an open read-only card on
its inspected data when the picker advances. The [live tool catalog](../src/components/workspace-shell/live/liveTools.tsx)
resolves links, card actions, search and **Current work**. The shell owns
navigation and retains open reads. It has no authority to save.

**Verify** Open a comparison from chat and search after reordering the tools.
Change one version and check that both ranges remain inspectable. Switch
layouts and cancel closing an inactive editor. Its input and the unsent
message must still belong to their original targets. Apply one layout,
try another and cancel. Reopening Appearance must show the applied choice.

### A-02: Read, refresh and invalidation

1. Associate each request and result with its object, version and active scope.
   Cancel obsolete work where possible and ignore late results that no longer
   match; old data must not briefly appear as the newly selected object.
2. Keep checking for a newer version separate from adopting it. External changes
   produce an explicit newer-version or behind notice. They do not silently
   replace inspected content, editor input or the working-copy baseline.
3. An acknowledged local write refreshes the affected Draft projection and
   invalidates dependent current-version calculations and readiness. Reconcile
   the read with the acknowledged revision; a failed or older read cannot erase
   the acknowledgement. Preserve remaining local edits and detect overlap
   before applying them to a changed baseline.
4. Loading, confirmed empty, unavailable, refreshing and stale are distinct.
   Only a successful response for the intended object can establish emptiness.
   Retained data remains labelled with its original identity during refresh or
   failure; it does not establish the requested newer version's readiness.
5. Fixed Review and Commit content stays pinned. Historical content uses its
   own identity and never falls back to the live Draft.
   - **Applies when** opening or refreshing a fixed Review URL with a snapshot ID.
   - **Action** Use the requested ID as the URL identity and read the requested
     snapshot's values and evidence. A later Decision or Commit for the same
     Transition and reviewed subject may appear alongside it. Link explicitly to
     the result snapshot or Commit.
   - **Block when** a later result belongs to a different Transition or reviewed
     subject, or its identity cannot be verified. Keep the requested snapshot
     visible. A refresh preserves the URL identity. A different historical
     object requires explicit navigation and its own load.
   - **Verify** Reopen a pre-decision link after Commit. The address and original
     review evidence stay fixed, and the result link opens the exact result.

[B-03](business.md#b-03-the-version-being-reviewed) defines which version a user
reviews. Notification transports and refresh intervals are implementation
choices; correctness must not depend on a particular poll interval or a
notification arriving before the next guarded command.

**Acceptance:** late responses, external revisions, empty results and failed
refreshes preserve the correct object and state. A revision change never reuses
old readiness as authorization for the new revision.

### A-03: Write acknowledgement and recovery

Model command outcome separately from subsequent projection reads.

| Outcome | Required handling |
| --- | --- |
| Not sent / local validation rejected | Retain input; do not imply a server write. |
| In flight | Serialize conflicting submissions; retain the exact command identity, payload and expected versions. |
| Authoritatively refused | Display the structured reason and retain usable input. A concurrency refusal does not authorize overwriting the newer Draft. |
| Outcome unknown | Retain the original command and uncertainty. Use an existing receipt/status capability to resolve it; any allowed retry uses the same command identity, payload and preconditions. |
| Write acknowledged | Record the returned outcome and revision, including reused/no-change outcomes. Remove only local edits confirmed by that acknowledgement. |
| Acknowledged, read unavailable | Continue to say the write was confirmed and the display could not refresh. Retry the read, not a newly invented save. |

A timeout, abort or disconnected browser does not prove that a write was undone.
Missing recovery capabilities remain explicit limitations; do not invent a new
backend API or report success without authoritative evidence. Changed input or
preconditions form a new command only after resolving the original outcome and
rechecking the current context.

Keep any edits made after submission separate from the submitted batch. Neither
a late acknowledgement nor a failed refresh may clear them. Results from a
previous scope cannot update the newly selected scope. A new authoritative
revision invalidates unprepared assumptions; an existing fixed Review remains
readable with its own status.

**Recovery across refresh**

- **Applies when** a write outcome is unknown and the application supports
  querying its result or retrying the exact command.
- **Action** Query the authoritative result first when a supported lookup is
  available. Retain across refresh only the data needed for an exact retry, scoped
  to the authenticated session, principal and command subject. Keep this
  recovery data separate from the unsaved working copy. Clear it when the outcome
  is confirmed, the user signs out or the session or principal changes.
- **Block when** the session or subject cannot be verified, the original command
  cannot be reconstructed exactly, or retry is unsupported. Skip cross-refresh
  retention and retry in these cases. Limit recovery to supported result lookup
  and leave the outcome unconfirmed until verified.
- **Verify** After a lost response, refreshing in the same session can recover
  the result or retry with the original command identity, payload and
  preconditions. Signing out or switching accounts in the same tab prevents
  recovery or submission of the previous session's command.

**Acceptance:** cover write-success/read-failure, lost response and exact retry,
concurrent refusal, edits made during submission and late completion after a
scope change. User-facing outcomes follow [B-05](business.md#b-05-failure-and-recovery-feedback).

### A-04: Module responsibilities and exceptions

Retain the four-layer boundaries above and apply these placement rules:

- Hooks own React lifetimes and interaction coordination. A simple request used
  by one workflow may call an infrastructure adapter directly; an empty wrapper
  is not required for every endpoint.
- Share a write use case in `commands/` when multiple entries need it or it
  coordinates a reusable business operation. Share reads in `queries/` and pure
  comparisons/projections in `domain/`. All entries use the same policy and
  identity rules rather than reimplementing them.
- `queries/` exposes reads and `commands/` exposes writes. Existing mixed helpers
  are implementation gaps to separate when the affected operation is changed;
  they are not a new exception or a mandate to move the entire codebase now.
- Stores remain passive. Shared types belong in `types/` or the owning contract,
  static values in `data/`, and technical helpers in `utils/`. These directories
  must not hide business policy, I/O or reverse dependencies to evade a layer
  boundary. Domain helpers must remain deterministic and free of I/O.
- Page-level direct data access is limited to the existing reviewed allowlist
  in the boundary test. Extending an exception requires an explicit reason,
  scope and matching check update; directory placement alone grants no exception.
  Next.js server transport remains separate from application mutation authority.

Use the [shared UI responsibility map](shared-ui.md#how-the-parts-cooperate)
to identify which callers share a decision.

**Acceptance:** check dependency boundaries and the affected shared operation's
callers. A layout or label change must not introduce an additional evaluator for
version identity, permission, readiness or recovery.

### A-05: Supported and compatibility paths

| Path class | Target boundary |
| --- | --- |
| Workspace Content editing and verified proposal publication | Use the authoritative authoring Draft and guarded application capabilities, with the ownership and outcome rules above. |
| Dedicated or inline Schema editing | Address the same explicit Workspace/candidate and exact definition; share the business rules in B-04. |
| Exact-source configuration | May use its own supported source-transition capability; it must retain its exact-source semantics and the same application authority. |
| Legacy `workspaceTool=edit` / `reviewPane=edit` editing addresses | Open Compose for the intended Workspace or branch. Starting the editor and initializing a Draft require an explicit user action. |
| Historical Review, Commit and operation evidence | Keep exact-version reads available; historical data does not become current mutation authority. |

A compatibility adapter is supported only when it can identify the exact current
object and use an authorized capability with its required preconditions. If it
cannot, expose read-only history or a clear unsupported action with a valid
canonical destination; do not substitute defaults or weaken guards.

Before retiring a path, identify its callers, address mapping, command authority
and exit condition. Do not add new callers to a superseded write path. Migrate
the final caller before deleting compatibility code, and preserve historical
evidence. This contract specifies the target; it does not claim these paths
have already migrated or authorize deleting them in a documentation change.

**Acceptance:** old addresses resolve to the intended Workspace or exact
historical object; supported writes obey the same guards; unsupported writes
are explicit; retirement keeps history readable.

<a id="repository-url-principles"></a>

#### URL and navigation rules

Apply these rules to new and changed WebUI links and controls.

- Put the destination and the selected object's identity in the path. Use the
  resolved repository address. An explicitly selected branch belongs in the
  path, including a single-branch History filter. Default-branch State uses
  the repository root; omit only the terminal `/branches/main`, keeping
  explicit branch paths for subpages such as `/branches/main/schemas`.
  All-branch lists use the repository path, without a synthetic `all` branch.
  Repository-wide Run, Pull request, Community and Settings pages do not
  select a branch. Exact Commit and Review numbers remain repository-scoped;
  filtered History return context can use `returnTo`. Keep the project-ID
  entry for repositories awaiting a canonical address. Old `branch` queries
  remain compatibility inputs. Global Explore adoption-target parameters
  describe the destination Workspace, not the branch of the catalog page.
- Keep shareable presentation and filter values in concise query parameters.
  Numbered pagination may use `?page=2`. Keep opaque paging cursors in the
  request or the current tab's history. An explicit view must take precedence
  over a personal preference. Omit a default only when the address still
  restores the intended result. Use a fragment to address a section on the page.
- After ordinary repository creation and setup succeed, open the default-branch
  State with `view=overview`. Keep the supported Schema `returnTo` flow when
  supplied. This changes the landing page, not initial Workspace or conversation
  creation. Ordinary repository entry preserves its saved reading preference;
  opening an explicit view does not overwrite that preference.
- Use readable names, versions or stable project-scoped numbers in regular
  user-facing addresses. Check project access before resolving a historical
  number, then apply the existing checks to the exact object. Keep full
  hashes and internal IDs available in technical evidence, API requests and
  supported legacy links. Invitation and share credentials follow their own
  access flows. Fixed Review and Commit identity follows
  [A-02](#a-02-read-refresh-and-invalidation).
- Generate the canonical address at the entry point. Treat supported old
  paths and query forms as inputs to compatibility handling. Preserve the
  original object, relevant view state and valid anchor. Encode each value once
  as a URL component. If an exact object is missing or outside the current
  scope, show that result. Opening a link can restore navigation and view
  state. Draft initialization and writes require an explicit user action.
- Derive the return destination when there is an unambiguous default. Keep
  same-tab Settings return context and Run paging in history state. Use
  `returnTo` when a shareable address needs to restore a supported source such
  as a filtered list. Validate the destination within the receiving route's
  allowed scope and use the default for an invalid target.
- Use links for page navigation and mark the active destination. Use selection
  controls for filters and accessible tabs for switching associated panels.
  Browser titles identify the page and its object when a name, version or
  number is available.

**Verify** direct opening, refresh, copying to a new tab, browser back and
forward, and supported old links. Check exact identity, authorization, and
valid anchors during normalization. Confirm that reopening a navigation
address leaves persisted data unchanged.

#### Workspace Shell navigation

Open chat on `main` at `/{owner}/{repo}/workspace-shell`. For another branch
use `/{owner}/{repo}/branches/{branch}/workspace-shell`. Encode the branch as
one path segment. The ID fallback uses `/project/{projectId}?tab=workspace-shell`
and an optional `branch` parameter. Carry an explicit branch across repository
tabs. Drop private Workspace IDs, Schema candidates and fixed Review selections.

[Live Workspace](../src/components/workspace-shell/live/LiveWorkspace.tsx)
reads the selected branch's workspaces under the current project and session.
Prefer the user's active branch workspace. A missing branch or mismatched
Draft leaves branch navigation available. Opening the page never saves a Draft
or sends a message. Require explicit preparation for an uninitialized Draft.

The [Branches card](../src/components/workspace-shell/live/BranchCard.tsx)
uses the repository's branch inventory and creation command. Switch after
the server acknowledges the requested name and project. Load the target
branch's inherited workspace even if an older project list is cached.
Isolate open tools, conversations and pending input by their owning scope.
Keep the existing [Workspace editor protections](business.md#b-01-local-edits-and-save-meaning).

Load the [sample](../src/components/project/RepositoryWorkspaceSample.tsx)
only on request. Its actions stay local. Returning to chat, leaving the page
or reloading clears the [examples](business.md#workspace-shell-sample-data).

**Verify** Switch branches with unsent text, return and check the original
composer. Reject late data for a different branch. Check that a sample edit
leaves the live [conversation and Draft](workspace-chat.md) unchanged.

## Current implementation gaps

| Contract | Observed behavior |
| --- | --- |
| A-04 | A relative import of the same module can bypass checks that match its alias. The app allowlist also records module imports rather than operations. The project page's allowed [YSchema validation query module](../src/queries/yschemaValidation.ts) exposes both a read and a write. |
| A-05 | Diff, source evidence and project-scoped Schema releases still have routes or producers that carry internal identifiers. Some compatibility link builders still emit old forms when their caller only has an internal identifier. |
