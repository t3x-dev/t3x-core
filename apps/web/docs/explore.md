# Explore and Public Project contracts

## Scope

This document owns the WebUI's public reading and navigation behavior for Explore.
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
