# Explore and Public Project contracts

## Scope

This document owns the public catalog semantics and WebUI reading behavior for Explore.
It does not grant repository access or change publication authority. Current
namespace membership and project grants are evaluated by the server under the
[Namespace Authority contract](../../../docs/architecture/namespace-authority-v1.md).

## E-01: One project page for everyone

- Every project has one address, `/{owner}/{name}`. There is no separate public
  copy. The server decides what the reader may see at that address.
- Without repository access, a public project shows its introduction: name,
  owner, description, tags, README, and links to currently eligible published
  works. When the owner shares values, it also shows the values, Schema and
  history of `main`. Drafts, Reviews, sources, settings, private metadata and
  every other branch stay with the people who have access.
- Sharing values is a stored choice of the owner (`public_reading`), separate
  from visibility. A project that was public before this choice existed keeps
  showing only its introduction until its owner agrees in Settings. A project
  that stops being public loses the choice.
- A private, unlisted or deleted project and one that never existed give the
  same answer, so an address never reveals that a project exists.
- An address that names a branch, a Commit or another selection asks a visitor
  to sign in. Signing in returns the visitor to the project they were reading,
  with their own access. No switch between visitor and member exists.
- Public reading reads public data only; it does not initialize a Draft,
  auto-save, or prepare a Review. History shows public account names, never an
  email address.

**Verify:** compare visitor, signed-in outsider, viewer, editor, manager, and
revoked-grant responses for a shared, an introduction-only, a private and a
missing project. Confirm private source fields never appear in public
responses. Direct protected routes and writes remain server authorized.

## E-02: Tags, publisher and search

- Schema tags belong to the artifact identity, Content tags to the fixed snapshot,
  and Project tags to the repository profile. Saving a tag list trims whitespace,
  drops blanks, and treats case variants as one identity. The first accepted
  spelling in that list is displayed; artifact metadata and Project profile edits
  retain the existing spelling for an identity they keep. Similar spellings remain distinct.
  Public readers normalize historical tag lists without changing stored history.
- Public tag suggestions include only currently eligible works of the requested
  object type. Suggestions, keyword matching and exact tag filters use the same
  case-insensitive tag identity. A tag on a public detail links to the
  results of that object type in Discover. Schema Topic group membership remains a separate
  editorial mapping.
- Schema Publisher comes from its stored publishing namespace; project-owned
  definitions use their current repository namespace, and built-in official
  definitions use the system identity `t3x`. An old community artifact with no
  recorded publisher reports that identity as unavailable. The canonical name
  prefix never grants or substitutes a Publisher identity. Content Publisher is
  the snapshot's publishing namespace; Project Publisher is its namespace.
- Keyword search covers the public name, description or summary, actual
  Publisher, and tags for each object type. Project introductions show at most
  4096 Unicode characters of description; guest and signed-in public catalog
  searches match only that same visible prefix. Internal project searches retain
  their own scope.

## E-03: Discover results and exact Schema releases

- Public Schema lists show one work per artifact. Its
  representative is the newest active or published release by publication
  timestamp, with stable version ID ordering for equal timestamps. Filtering
  for public eligibility and grouping happen before pagination. Draft,
  deprecated, archived, private, and unavailable releases cannot represent a
  public work. Other catalog readers may still list every eligible version.
- A result card displays the work's current public identity and the selected
  release's definition type and version. Opening, sharing, or using that card
  resolves the exact version and verifies its stored hash; later publications
  do not retarget an older link.
- Discover lists Projects, Schemas and Content in separate sections. Search and
  one tag apply to all of them. Topic, kind and publisher describe Schemas
  alone, so choosing one shows Schemas only. The existing seven Topic mappings
  remain editorial aliases pending a separate mapping decision.
- `schema` denotes a complete published definition, `core` a base definition
  for composition, and `module` an extension for composition. These are
  definition types, not Topic groups or runtime compatibility claims.

## E-04: Loading and return state

- Schema, Content, and Project sections load and paginate independently. A
  failed first page, a failed Topic list, and a failed later page have separate
  feedback and retry actions. A later-page retry resumes from that page's
  cursor and preserves every successfully loaded row. An empty section is left
  out. When every section is empty, one message says so.
- Returning from a detail restores the query, paging depth, scroll position,
  and original control when that item remains eligible. The page re-reads rows
  under current public access instead of persisting old public data in the
  browser. A withdrawn item is not restored as a result.

## E-05: Discover entry, cards and editorial selections

- The page opens with the [T3X art](design.md#t3x-art). A visitor can open one
  real public project from there: a picked one, or else the one that shares the
  most fields. A member can open the project they changed last, and then finds
  their four latest projects.
- Projects, Schemas and Content use one card: the item's own icon, name, short
  description, owner and number of fields. The whole card opens the item. A
  review status appears only on the reader's own projects.
- A project shows the icon its owner picked, or the first letter of its name.
  The T3X art never stands for somebody's work. A project that shares only its
  introduction does not reveal its field count.
- A featured Schema pins an exact version and hash, Content pins a fixed
  snapshot, and Project pins its public identity. The public API resolves each
  selection under current publication and visibility rules, omitting any
  withdrawn, archived, private, deleted, or mismatched target. The reviewed
  reason is shown as editorial context, separately from the author's public
  description or summary. New official identities or placement policies require
  their separate decision.

## E-06: Exact Schema version reading

- The public reading resolves an exact published Schema version and verifies its
  stored hash. Its structured view and YAML view use the same public definition.
  That definition includes nodes, nested children, fields, required keys,
  enums, valid constraints, relation types, and rules. Registry provenance,
  private source references, authoring records, and unpublished starter data
  are excluded from the visitor response. Legacy field defaults remain excluded
  from that projection under the existing privacy boundary.
- Version selection lists currently public releases of the same artifact.
  Selecting one changes the exact reading URL and reloads its definition,
  example, release notes, and use target together. The repository's version
  browser and Explore share the read-only definition renderer; their write and
  navigation actions remain outside it. Reading does not create a Draft or
  Review.
- Public Content examples match the exact canonical name, version, and hash
  and remain published at read time. A source repository link appears only when
  that snapshot permits showing its source and the repository is currently
  public and available. A private or withdrawn source is never exposed through
  the example projection.

## E-07: Use an exact Schema version

- An anonymous reader signs in with the current exact release URL as the local
  callback, including the list it came from. After sign-in, the same release is
  read again under current publication and authorization before any use action.
- The destination picker lists only projects for which the current reader has
  `project:edit`. Filtering and pagination remain active even if a page contains
  no eligible rows after the server's final authority check. An existing
  Workspace target is rechecked before importing; otherwise the selected exact
  release is saved as a Studio candidate for the chosen project.
- Candidate creation pins the canonical name, version, source identity, and
  expected hash. The server rechecks destination edit authority and current
  source availability on every write, including an idempotent retry. A missing
  release, hash conflict, lost grant, or unavailable candidate is reported
  without claiming that the release was successfully added.

## E-08: Fixed public Content reading

- A public Content detail reads one published snapshot ID. Its title, summary,
  publisher, tags, timestamp, semantic trees, relations, and raw JSON all refer
  to that same fixed record. The reader may expand structure and copy the public
  payload; opening it does not load a repository Draft or Review.
- `unbound` means the snapshot had no Schema, `unknown` means the binding could
  not be established, and `bound` with no public release means the recorded
  binding has no currently available exact public version. Only a release that
  still matches the stored canonical name, version, and hash gets a link.
- A source repository link appears only while the snapshot allows source
  disclosure and that repository is currently public and available. A source
  rename updates its public label; a visibility change or deletion hides the
  association without changing the fixed body. Withdrawing the snapshot removes
  its public detail and catalog entry.

## E-09: Schema publication preview

- Publication starts from a saved, checked Studio candidate and its exact
  Workspace revision and review hash. The author enters the public identifier,
  version, display name, description, tags, release notes, and license. The
  publishing namespace is derived from current repository ownership and
  authorization, never chosen by client text.
- The server previews the same normalized release manifest it will publish,
  projected through the visitor field whitelist. The preview shows the actual
  publisher, public definition, and any currently eligible exact Content cases
  and source links. A changed field or checked candidate requires a new preview.
  Confirmation pins the preview's artifact hash; a changed publication is
  rejected before writing.
- A successful confirmation returns the immutable release identity and hash
  with an exact version link. Public catalog and visitor detail must resolve
  that same name, version, and hash. Current association visibility is checked
  again when a visitor reads the release.

## E-10: Published Schema metadata

- A public Schema identity belongs to its publishing namespace. Only a member
  with `namespace:update` may change its display name, description, tags, or
  active/archived state. The server also verifies the exact namespace ownership
  and a metadata revision before writing. The originating project does not own
  this public identity.
- Catalog, search, and visitor detail read the current identity metadata.
  Publishing another version under the same name inherits that metadata; its
  visitor preview displays the inherited values. Managers can edit the shared
  identity after publication. A metadata edit never rewrites a version manifest,
  definition hash, or exact version link.
- Archiving removes every version from the public catalog and visitor detail;
  restoring makes the same exact releases available again. Publishing a new
  version while the identity is archived requires restoring it first.

## E-11: Content publication preview

- The author starts at an exact committed source and confirms its Commit digest
  alongside the public title, summary, publishing space, and tags. The space
  comes from current repository ownership and `content:manage` authority, not
  a client-selected identity. Tags use the shared public input and identity rules.
- The server builds a fixed semantic body from that Commit and projects only a
  currently public exact Schema release and an eligible public source link.
  The visitor preview shows the body, metadata, binding status, and visible
  links. Confirmation recomputes the same publication inside its transaction
  and checks the preview digest before saving; a change requires a new preview.
- Confirmation returns a snapshot ID and a direct fixed public detail link.
  Public detail reads the saved body and metadata. Schema and source links are
  checked against current public availability when read; their disappearance
  does not change the fixed body.

## E-12: Published Content metadata

- A current publishing namespace manager with `content:manage` may edit an
  active snapshot's title, summary, and tags from its published works list.
  The server checks the exact namespace ownership under the namespace lock.
  Withdrawn snapshots cannot be edited or read publicly.
- Metadata edits update the catalog, search, and visitor detail for that one
  snapshot. They do not change its ID, fixed body, body hash, Commit evidence,
  Schema binding, publication time, or link. Changing the body requires a new
  publication from an exact Commit, producing another snapshot ID.
- Source repository visibility affects only the currently eligible public
  source association. A source becoming private or unavailable does not remove
  or rewrite a published snapshot's fixed body or public metadata.

## E-13: Project public introduction maintenance

- Repository name, description, README, and tags are maintained through the
  existing project edit operation. The server requires `project:edit` for each
  write, regardless of visibility. Editing this profile does not create a
  business Commit or alter historical State.
- Publication uses the existing explicit visibility operation. A public
  repository's introduction, directory, keyword search, and tag filters read
  the current saved profile; an edit appears on the next public read. Returning
  the repository to private removes it from public reading and discovery.
- Creation defaults to private. For a new empty project, choosing Everyone
  and submitting the form confirms publication of the introduction and
  the values described in [E-01](#e-01-one-project-page-for-everyone).
  The server checks permission to create and publish. It records the visibility
  change and creates the project in one transaction. Publication failure rolls
  back creation. Imports, copies, and templates keep their separate sharing step.
- What a visitor can read beyond the introduction follows
  [E-01](#e-01-one-project-page-for-everyone).

**Verify:** At the private project limit, create an empty project with Everyone
selected. Check the public result, a single publication event, and unchanged
private usage. Verify that an unconfirmed or unauthorized request creates nothing.
