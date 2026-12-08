# Explore and Public Project contracts

## Scope

This document owns the public catalog semantics and WebUI reading behavior for Explore.
It does not grant repository access or change publication authority. Current
namespace membership and project grants are evaluated by the server under the
[Namespace Authority contract](../../../docs/architecture/namespace-authority-v1.md).

## E-01: Public Project introduction and navigation

- A Public Project introduction is readable while that repository is public and
  available. It contains only public repository identity, description, tags,
  README, and links to currently eligible published works. The introduction
  does not grant access to repository State, branches, history, Workspace,
  Review, Run, or private project metadata.
- The server projects the current reader's readable areas and available actions
  from stored authority. Visitors and signed-in readers without repository
  read access can read the introduction and eligible exact Schema releases and
  Content snapshots. State, branch selection, and history links require
  `project:read`. Settings appears only when the reader has a repository
  management action beyond `project:edit`; each operation still checks its own
  authority at the server. A lost grant must disappear from the next projection.
- The overview names the actual publisher namespace when available and states
  when it is unavailable. A repository-level license must not be inferred from
  a Schema release, README text, or private State; when no declared repository
  license is available, the overview says so. Individual releases retain their
  own license information.
- Public reading retains navigation, search, filtering, exact-version links,
  source viewing, expansion, and copying where those readers exist. Edit links
  require the corresponding projected action. A temporarily unavailable action
  explains its unmet condition. Opening the public introduction reads public
  data only; it does not initialize a Draft, auto-save, or prepare a Review.

**Verify:** compare visitor, signed-in outsider, viewer, editor, manager, and
revoked-grant projections. Confirm private source fields never appear in public
responses. Check the rendered introduction and narrow layout separately from
business-flow acceptance; direct protected routes and writes remain server
authorized.

## E-02: Tags, publisher and search

- Schema tags belong to the artifact identity, Content tags to the fixed snapshot,
  and Project tags to the repository profile. Saving a tag list trims whitespace,
  drops blanks, and treats case variants as one identity. The first accepted
  spelling in that list is displayed; artifact metadata and Project profile edits
  retain the existing spelling for an identity they keep. Similar spellings remain distinct.
  Public readers normalize historical tag lists without changing stored history.
- Public tag suggestions include only currently eligible works of the requested
  object type. Suggestions, keyword matching and exact tag filters use the same
  case-insensitive tag identity. A tag on a public card or detail links to Browse
  results of that object type. Schema Topic group membership remains a separate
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

## E-03: Browse results and exact Schema releases

- Public Browse and recent Discover Schema lists show one work per artifact. Its
  representative is the newest active or published release by publication
  timestamp, with stable version ID ordering for equal timestamps. Filtering
  for public eligibility and grouping happen before pagination. Draft,
  deprecated, archived, private, and unavailable releases cannot represent a
  public work. Other catalog readers may still list every eligible version.
- A result card displays the work's current public identity and the selected
  release's definition type and version. Opening, sharing, or using that card
  resolves the exact version and verifies its stored hash; later publications
  do not retarget an older link.
- Browse sections identify Schemas, Content snapshots, and Public Projects
  separately. In All, Topic filters only Schemas; Content and Projects retain
  their independent filters and results. The existing seven Topic mappings
  remain editorial aliases pending a separate mapping decision.
- `schema` denotes a complete published definition, `core` a base definition
  for composition, and `module` an extension for composition. These are
  definition types, not Topic groups or runtime compatibility claims.

## E-04: Browse loading and return state

- Schema, Content, and Project sections load and paginate independently. A
  failed first page, a failed Topic list, and a failed later page have separate
  feedback and retry actions. A later-page retry resumes from that page's
  cursor and preserves every successfully loaded row. An empty public directory
  is distinguished from a filtered search with no matches.
- Returning from a detail restores the Browse query, layout, paging depth,
  scroll position, and original control when that item remains eligible. The
  page re-reads rows under current public access instead of persisting old
  public data in the browser. A withdrawn item is not restored as a result.

## E-05: Discover entry and editorial selections

- Discover's object categories and typed topics open the corresponding Browse
  results. Schema Topic aliases remain the existing editorial mapping;
  Content and Project topics are public tags of their own object type.
- A featured Schema pins an exact version and hash, Content pins a fixed
  snapshot, and Project pins its public identity. The public API resolves each
  selection under current publication and visibility rules, omitting any
  withdrawn, archived, private, deleted, or mismatched target. The editor and
  reviewed reason are shown as editorial context, separately from the author's
  public description or summary. New official identities or placement policies
  require their separate decision.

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
  callback, including its Browse context. After sign-in, the same release is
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
- A visitor can read the public introduction and eligible published works, but
  receives no repository path, State, branches, history, or private metadata
  without the corresponding current repository permission. The owner can open
  the public introduction from visibility settings after publication.
