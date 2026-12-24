# T3X WebUI

Web frontend for T3X structured-state workflows. This is a preview surface;
see the repository's [stability summary](../../docs/stability.md).

## Documentation

| Document | Responsibility |
| --- | --- |
| [Agent guide](AGENTS.md) | Task scope, required reading and verification |
| [Product evolution](docs/product-evolution.md) | Developer initiative, decision authority, capability migration and retirement |
| [Shared UI responsibilities](docs/shared-ui.md) | Find the owner of a rule, coordinate changes across views and extend shared behavior |
| [Workspace Shell](docs/workspace-shell.md) | Open chat, switch or create a branch, inspect a proposal and try the optional sample |
| [Workspace chat](docs/workspace-chat.md) | Choose a reply, resolve its target and verify a user action |
| [Architecture](docs/architecture.md) | Module boundaries, state ownership, transport and frontend contracts |
| [Business contracts](docs/business.md) | Core objects, workflow rules and frontend business contracts |
| [Schema and Instance](docs/schema-instance.md) | Diagrams of the domain model, user actions and change states |
| [Explore contracts](docs/explore.md) | Public reading, Project introduction and permission-based navigation |
| [Design principles](docs/design.md) | [Information architecture](docs/design.md#information-architecture), layout, visual semantics, accessibility and design review |
| [Object rendering](docs/object-rendering.md) | Distinguish required facts from suggested ways to present them |
| [Design references](docs/references/README.md) | Compare complete tasks in Workbench and inspect examples in the Object Atlas |
| [Repository guide](../../AGENTS.md) | Project-wide architecture and development constraints |

The architecture and business documents distinguish normative contracts from
descriptive implementation maps. They define the target for changes; adoption
does not certify that existing code already conforms.

### Repository contracts relevant to WebUI

Use the references below when a task touches the corresponding system behavior.
Routine WebUI work needs only the relevant frontend contracts and repository
guidance. The rest of the root `docs/` directory is optional background for
WebUI work unless a task explicitly touches its subject.

| When changing | Read for |
| --- | --- |
| Review, decisions, or commits | [Transition Application Convergence](../../docs/architecture/transition-application-convergence.md) for immutable review evidence and the authoritative mutation path |
| Workspace ownership, saving, or conflict recovery | [Reliable Workspace Gate 1](../../docs/architecture/reliable-workspace-gate-1.md#frozen-behavior) for private drafts, guarded writes, and reconciliation |
| Roles, collaboration, or request identity | [Namespace Authority](../../docs/architecture/namespace-authority-v1.md) for roles and project grants, and [Request Principal](../../docs/architecture/request-principal-migration-baseline.md) when changing how WebUI forwards authenticated requests |
| Connecting an MCP Agent from Web or Chat and managing its repository access | [Repository delegation](../mcp/docs/business-capabilities.md#repository-delegation) and [authorization coordination](../mcp/docs/authorization-coordination.md) for preselection, consent, the originating chat and revocation |
| Committed State export | [Exact Committed State Export](../../docs/architecture/state-export.md) for version identity and complete export |
| Repository names, addresses, or redirects | [Repository Addresses](../../docs/repository-addresses.md) for canonical names, stable identity, and historical addresses |

## Development

Run these in separate terminals from the repository root:

```bash
pnpm dev:api
```

```bash
pnpm dev:webui
```

Default development ports are `8000` for the API and `3000` for WebUI. Browser
HTTP requests use WebUI's same-origin `/api` proxy. For environment variables,
authentication and self-hosted evaluation, use the [deployment guide](../../docs/deployment.md).

The app uses Next.js 16, React 19 and TypeScript, with Tailwind CSS, CSS Modules,
shared UI components and Zustand. See [package.json](package.json) for current
dependencies and scripts, and the [source map](docs/architecture.md#source-map)
for directory responsibilities.

## Checks

Run from the repository root; select checks according to the
[repository verification policy](../../AGENTS.md#verification).

```bash
pnpm check
pnpm --filter t3x-webui typecheck
pnpm --filter t3x-webui check:boundaries
pnpm test:webui
```

For a focused test, use `pnpm --filter t3x-webui exec vitest run <test-file>`.
Use `pnpm build:webui` when a build is relevant to the change. Browser business
acceptance is a separate activity with agreed scenarios; automated checks and
screenshots do not establish it.
