# Shared UI responsibilities

Start with the decision a feature needs. A rule can apply across the product
even when every page renders its own controls. A shared button only owns its
interaction and presentation. It cannot determine whether a save succeeded.

## Where a rule belongs

| Question | Owning reference | Typical implementation |
| --- | --- | --- |
| What does the user see, read or operate? | [Design](design.md), [interface language](design.md#interface-language) and [object rendering](object-rendering.md) | Semantic colors, UI primitives, task layouts, copy and accessible names |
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
| Workspace Shell | Conversation navigation, the panel, focus and layout | Resolve an entry to its target. Keep pending input when the panel closes. |
| Shared work in a workspace | Working copy, versioned reads and the outcome of a shared operation | Chat and cards use the same projection. Follow [state ownership](architecture.md#a-01-state-ownership-and-sharing) and [edit boundaries](business.md#b-01-local-edits-and-save-meaning). |
| One tool instance | Unapplied input, selection, local validation, confirmation and feedback | Give the shared operation the exact object and version. Keep another target's input separate. |

These scopes describe who owns a decision within the existing
[frontend layers](architecture.md#established-boundaries).

### Choosing a view

Let the owning view supply the selected value and handle changes. Use
[`useViewPreference`](../src/hooks/shared/useViewPreference.ts) for a single
choice and `useFilterSelection` for a set of filter IDs. The owner supplies
the key, scope and available choices. Call `select` for a user choice and
`show` for temporary navigation. Existing settings and session stores can
apply the same [selector preference rules](architecture.md#selector-preferences).
Keep browser storage out of generic tabs and dropdowns.

### Workspace Shell example

Use the [panel guide](workspace-shell.md#use-the-panel) to identify the action
and the [layout guide](design.md#workspace-shell-layout) to place it.
The [repository tab](../src/components/project/projectTabModel.ts) follows
[Workspace Shell navigation](architecture.md#workspace-shell-navigation).
The [page](../src/components/project/RepositoryWorkspaceShell.tsx) opens a
[live conversation](workspace-shell.md#live-chat). The [Branches card](../src/components/workspace-shell/live/BranchCard.tsx)
offers branch selection and creation. Follow the rules for
[live saves](business.md#workspace-chat-proposals).
Keep its text in the [English interface](design.md#interface-language).

| Change | Start here | Check |
| --- | --- | --- |
| Add a rich reply | [Interaction contract](workspace-chat.md) and [renderer](../src/components/workspace-shell/live/RichMessage.tsx) | Check the allowed target, historical fallback and who can act. |
| Rename or add a tool | [Tool definition and reference resolution](../src/components/workspace-shell/shell.ts) and [English text](../src/components/workspace-shell/copy.ts) | Check [target identity and comparison ranges](architecture.md#workspace-shell-targets-and-lifetime) across chat and card links. |
| Show a change | [Change card](../src/components/changes/ChangeCard.tsx), [change row](../src/components/changes/ChangeRow.tsx) and [names and headlines](../src/domain/changes/changePresentation.ts) | Follow the [change rules](design.md#changes). Check chat, Review, History and pull requests together. |
| Show the parts of a page | [`Tabs`](../src/components/ui/tabs.tsx), words on a line | The same look on State, Run, Compare and a pull request |
| Offer a small choice inside a card or a form | [`SegmentedControl`](../src/components/ui/segmented-control.tsx), such as Split or Unified | The arrow keys move the choice |
| Separate what is open from what is done | [`ListStates`](../src/components/page/ListStates.tsx), links with their counts | Reviews and issues use it. A filter stays in the address. |
| Put lists of changes in one panel | [Change box](../src/components/changes/ChangeBox.tsx) around the change rows, with its counts and one action for the whole list. The main box of a page has a title instead | It keeps the names and changes of every list in line. Check the draft beside the chat with a schema change and a changed value. |
| Let a person decide on proposed Schema changes | [Proposals](../src/components/schemas/SchemaProposals.tsx) in the Draft beside the chat, and their [words](../src/domain/schemas/schemaProposals.ts) | The chat [card](../src/components/workspace-shell/live/SchemaProposalCard.tsx) only shows them. Follow the rule to read first and edit on request. |
| List the schema part of a review or a pull request | [`ReviewSchemaChanges`](../src/components/workspaces/ReviewSchemaChanges.tsx), below the content with the same rows | Check the review page, an opened draft and an opened pull request in Reviews. |
| Show a rule of a schema | [Mark and outline](../src/components/schemas/SchemaLevel.tsx), the [card of one place](../src/components/schemas/RuleCard.tsx) and its [lines](../src/domain/schemas/ruleLines.ts) | Follow the rule to give a rule an outline. Check Strict, Guided and Free, a field with several rules, and a value that breaks one. |
| List the changes of a pull request | [`PullRequestChangeRows`](../src/components/project/PullRequestChangeRows.tsx) | The Overview passes `deciding`. Reviews only reads. |
| Show what a place holds | [Node row](../src/components/changes/NodeRow.tsx), the plain size of the change row | Follow the [three sizes](design.md#changes). Check Schema with and without a change, and on a phone. |
| List what a person can do with one thing | [Share row](../src/components/project/ShareRow.tsx): a name, how it stands in one line and one button. The row opens for the rest, one at a time. | Keep explanations inside the opened row. Check Share on a phone, with a design that waits and without one. |
| Explain where a value comes from | [Value story](../src/components/changes/ValueStory.tsx) is one card: the words on the left, then aligned lines for the person, the commit, the approval and the Schema rule. Build a view of it from `StoryCard` and `StoryRow`. For a change, use [two sides](../src/components/changes/SidesStory.tsx) or the [draft](../src/components/changes/DraftStory.tsx). [`findValueOrigin`](../../../packages/core/src/semantic/valueOrigin.ts) finds the commit. | Do not build another card for this. Check State, History, Reviews, pull requests and the Workspace together. |
| Add a tool card with scrollable content | Use [`ToolCard`](../src/components/workspace-shell/ToolCard.tsx) for the frame. Pass fixed actions through `action`. | Check [Workspace Shell scrollbars](design.md#workspace-shell-scrollbars). [Chat history](../src/components/workspace-shell/ChatHistory.tsx) has its own visibility rules. |
| Change how a tool opens or closes | [Shell](../src/components/workspace-shell/WorkspaceShell.tsx) and [panel](../src/components/workspace-shell/ToolPanel.tsx) | Check pending input when the panel closes and [card recovery](design.md#card-recovery). |
| Change card content or confirmation | [Card frame](../src/components/workspace-shell/ToolCard.tsx), [decision controls](../src/components/workspace-shell/CardDecision.tsx) and the affected [card](../src/components/workspace-shell/live/) | Verify the [visual priorities](design.md#cards-and-modules) and that cancelling preserves input. |

The card body owns scrolling. Leave the header and any fixed actions outside it.

Keep tool-specific decisions out of chat, the shell and the card frame.
When splitting, merging or retiring tools, identify which actions still
need an entry point and how to preserve unfinished work. Keep an old
reference only if it maps to one unambiguous target.

Use the [repository preview tests](../src/__tests__/components/project/RepositoryWorkspaceShell.test.tsx)
for local examples and the [address tests](../src/__tests__/domain/project/repositoryLocation.test.ts)
for navigation.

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
   merge or removal, update links, tests and obsolete controls.
   Preserve supported [compatibility paths](architecture.md#a-05-supported-and-compatibility-paths).

For example, renaming a tool changes its title and references. Its stable
target and open input survive the rename. Splitting a tool may require new
targets. A new label alone cannot change what gets saved.
