# T3X Documentation

T3X is the change engine for YAML and JSON: version control for structured state.
It helps people and agents review, validate, and commit changes without losing
their source, checks, decisions, or history.

YOps and YSchema remain independently useful engines. Their detailed package
documentation lives next to the code.

This directory contains curated project documentation that is intended to be
tracked in git, reviewed in pull requests, and published with the open source
repository.

## Documentation Policy

- `docs/` is for public, maintained documentation.
- `notes/` is for local working notes, AI-generated drafts, audits, and
  exploratory plans. It is ignored by git.
- Internal plans, screenshots, audit reports and per-PR progress logs never move
  into `docs/`. Extract only maintained developer contracts; put verification
  summaries in PR descriptions. CI enforces the internal-artifact boundary.

## Current Public Docs

- [T3X for developers](developers.md)
- [Deployment guide](deployment.md)
- [Webhooks](webhooks.md)
- [Alpha limitations](limitations.md)
- [Stability summary](stability.md)
- [Stability policy](release/stability-policy.md)
- [Transition application convergence](architecture/transition-application-convergence.md)
- [Reliable Workspace Gate 1](architecture/reliable-workspace-gate-1.md)
- [Fixed portable artifact](architecture/portable-artifact.md)
- [Request principal migration baseline](architecture/request-principal-migration-baseline.md)
- [Transition conformance](../packages/transition/conformance/README.md)
- [Branch protection](contributing/branch-protection.md)
- [PR and release guards](contributing/pr-and-release-guards.md)

## Related Root Files

- [`WebUI documentation`](../apps/web/README.md) indexes frontend architecture,
  core business contracts and agent guidance.
- [`README.md`](../README.md) is the first-stop product overview.
- [`AGENTS.md`](../AGENTS.md) gives cross-agent development guidance.
- [`CONTRIBUTING.md`](../CONTRIBUTING.md) covers contributor basics.
- [`SECURITY.md`](../SECURITY.md) covers security reporting expectations.
- [`RELEASE.md`](../RELEASE.md) declares the current npm release surface.
- `.github/` contains issue templates, workflows, ownership rules, and
  maintainer-facing release policy.
