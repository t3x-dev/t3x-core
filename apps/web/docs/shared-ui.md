# Shared UI responsibilities

Start with the decision a feature needs. A rule can apply across the product
even when every page renders its own controls. A shared button only owns its
interaction and presentation. It cannot determine whether a save succeeded.

## Where a rule belongs

| Question | Owning reference | Typical implementation |
| --- | --- | --- |
| What does the user see, read or operate? | [Design](design.md), including [interface language](design.md#interface-language) | Semantic colors, UI primitives, task layouts, copy and accessible names |
| What does an object, action or outcome mean? | [Business](business.md) and its [owning references](business.md#owning-references) | Shared projections, permitted actions and recovery for that operation |
| Who holds data and when can it change? | [Architecture](architecture.md#frontend-contracts) | State lifetime, request identity, invalidation, write acknowledgement and navigation |
| Who may perform an operation? | [System contracts](../README.md#repository-contracts-relevant-to-webui) | The authoritative service enforces access. WebUI reflects the result. |

Use the owning document for the rule. This page maps responsibilities and
examples. It adds no dependency layer or second source of business decisions.

## How the parts cooperate

| Scope | Owns | Hands off |
| --- | --- | --- |
| WebUI across routes | [Transport](architecture.md#transport-and-local-access), common feedback controls, theme, keyboard and focus conventions | Transport reports facts. The affected operation decides what those facts mean. |
| Repository page | Access and address resolution, header, navigation, page loading and unavailable states | Pass the resolved project identity to the active view. Keep page failure separate from one failed tool. |
| Workspace Shell | Conversation and tool navigation, tabs, focus, layout and close requests | Resolve an entry to its target. Ask the target about pending input before closing it. |
| Shared work in a workspace | Working copy, versioned reads and the outcome of a shared operation | Chat and cards use the same projection. Follow [state ownership](architecture.md#a-01-state-ownership-and-sharing) and [edit boundaries](business.md#b-01-local-edits-and-save-meaning). |
| One tool instance | Unapplied input, selection, local validation, confirmation and feedback | Give the shared operation the exact object and version. Keep another target's input separate. |

These scopes describe responsibility. A local preview may exercise navigation
and interaction with examples. A simulated result grants no authority over a
repository.

### Workspace Shell example

The repository [tab](../src/components/project/projectTabModel.ts) opens
`/{owner}/{repo}/workspace-shell`. [The page](../src/components/project/RepositoryWorkspaceShell.tsx)
uses the existing repository header and access checks. Its conversations,
layout choices and [example data](../src/components/workspace-shell/examples/tools.ts)
are local to the mounted preview. Refreshing or leaving the page resets them.
The adjacent **Workspace** tab still opens the live branch workspace.

| Change | Start here | Check |
| --- | --- | --- |
| Rename or add a tool | [Tool definition and reference resolution](../src/components/workspace-shell/shell.ts) and [English text](../src/components/workspace-shell/copy.ts) | Search, chat and card links still resolve the intended object and comparison range after reordering. |
| Change how a tool opens or closes | [Shell](../src/components/workspace-shell/WorkspaceShell.tsx) and [tab handling](../src/components/workspace-shell/ToolTabs.tsx) | Closing targets the right input. A render failure and retry stay in one tab. |
| Change card content or confirmation | [Card frame](../src/components/workspace-shell/ToolCard.tsx), [decision controls](../src/components/workspace-shell/CardDecision.tsx) and the affected [card](../src/components/workspace-shell/cards/) | Verify the [visual priorities](design.md#cards-and-modules) and that cancelling preserves input. |

For a merge, keep an old reference only if it maps to one unambiguous target.
Show an unavailable target when a reference can no longer be resolved.
[Repository preview tests](../src/__tests__/components/project/RepositoryWorkspaceShell.test.tsx)
exercise these boundaries with local examples.

### Example of a timeout

1. [Transport](../src/infrastructure/core.ts) reports that a response did not
   arrive. It has no information about the user's current tab.
2. A [read](architecture.md#a-02-read-refresh-and-invalidation) can show its
   last confirmed version and offer a refresh. A [write](architecture.md#a-03-write-acknowledgement-and-recovery)
   that might have reached the server remains unconfirmed until reconciled.
3. Follow [recovery feedback](business.md#b-05-failure-and-recovery-feedback)
   at the affected object. Keep usable input. Show a page-wide notice only
   when the issue affects the whole page. A late reply for another target
   cannot replace the current view.

## Adding, changing or retiring a rule

1. **Find its scope.** Name the affected task, entry points, object and
   lifetime. Check the table above and the [source map](architecture.md#source-map).
   Keep a feature-specific decision with its feature.
2. **Write it once.** Follow [maintenance and authorization](architecture.md#verification-and-maintenance).
   State when it applies, the observable outcome, the reason, any exceptions
   and how to check it. Link other surfaces to that definition.
3. **Share the part that must agree.** Use a design rule for wording, a token
   for a color, a component for repeated interaction or a shared operation for
   a business decision. Add a new owner only for a distinct responsibility.
   Identify its inputs, outputs, lifetime and consumers.
4. **Check callers and remove obsolete paths.** Exercise the normal case and
   a meaningful failure or exception. Verify shared entry points agree. For a
   merge or removal, update links, search terms, tests and obsolete controls.
   Preserve supported [compatibility paths](architecture.md#a-05-supported-and-compatibility-paths).

For example, renaming a tool changes its title and references. Its stable
target and open input survive the rename. Splitting a tool may require new
targets. A new label alone cannot change what gets saved.
