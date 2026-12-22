# Rendering objects in WebUI

Use this guide when presenting an object on a page, in a tool, in a message
or in an inspector. Decide what the reader needs to identify or judge before
choosing a component. These are design expectations for affected views.
The [owning contracts](shared-ui.md#where-a-rule-belongs) determine the
meaning, authority and lifetime of the data.

## How to use the guidance

| Level | What to do |
| --- | --- |
| **Must** | Preserve the facts below in every applicable representation. If the data cannot support a claim, narrow the claim or show what is unavailable. |
| **Should** | Start with the recommended patterns. Adapt, combine or replace them when another design serves the task better. Explain the tradeoff in review. |
| **Reference** | Use the [Object Atlas and Workbench](references/README.md) for examples and comparison. Improve on them freely within the contracts and the authorized task. |
| **Pending** | Keep an unverified assumption or suggested implementation out of the rules. Resolve it against the owning contract or obtain a decision before relying on it. |

A level applies to a particular claim or choice. A single example can
illustrate a required distinction with an optional layout. For instance,
a blocking failure must remain apparent when a report collapses. The number,
placement and color of its badges can change within the
[design principles](design.md#color-and-tokens).

## Must preserve

- **Identity and scope.** Keep a summary, its details and any selected item
  tied to the same subject, stage, version and comparison endpoints as
  applicable. Identify a change of subject. Label what a count measures.
  A partial view must say what it covers. A newer value cannot fill a gap
  in a historical read. Follow [version labels](business.md#b-02-object-and-version-labels)
  and [content representations](business.md#b-06-content-representation-and-consistency).
- **Availability and value.** Distinguish confirmed absence from an
  unavailable read. Preserve the distinctions between `null`, `""`, `false`,
  `0`, empty collections and strings such as `"false"`. Do not infer deletion
  from an omission in a filtered view. Follow the
  [read contract](architecture.md#a-02-read-refresh-and-invalidation).
- **Attribution and evidence.** Keep the author, source, explanation and
  applicable scope distinguishable. For instance, a
  [proposal group](../../../packages/api/src/lib/proposal-generation-projection.ts)
  can have evidence and several paths. Attribute a citation to a specific
  field only when the data establishes that link. A matching path or nearby
  message alone is insufficient. Show missing or ambiguous support where it
  affects the judgment.
- **Order and relationships.** Use recorded order, direction and parentage.
  Do not infer causation, overlap or start times from duration or proximity.
  For example, a [runner step](../../runner/src/schemas/run-record.ts)
  has an execution index and may identify a parent. A duration alone does not
  establish how the parent accounts for child time.
- **Outcome and risk.** Keep blocking issues, conflicts, stale evidence
  and material uncertainty visible at the decision point even with details
  closed. Preserve the [write outcome](architecture.md#a-03-write-acknowledgement-and-recovery)
  and distinguish [check results](business.md#b-07-check-scope-and-readiness)
  from a [Decision and Commit](business.md#change-and-authority). A successful
  step establishes only its own outcome.

## Recommended patterns (Should)

Use an **inline summary** to identify the subject and its consequential
state. Open a **full view** to inspect the scope and evidence. Use an
**inspector** when a selection needs detail beside its context. Skip layers
that add no useful decision. Preserve [navigation and return context](design.md#preserve-context-and-capabilities).

| Reader's question | Starting point | Example |
| --- | --- | --- |
| What changed between these versions? | Diff with named endpoints and paired values | [Field change](references/object-atlas.html#demo/field/full) |
| What is here and what type is it? | Structure with a path and typed values | [Field values](references/object-atlas.html#demo/value/full) |
| Which record should I open? | Table with comparable columns and a clear row target | [Run index](references/object-atlas.html#demo/runs/full) |
| What happened in what order? | Sequence with expandable steps | [Trace](references/object-atlas.html#demo/trace/full) |
| What did the source actually say? | Passage with an attributed excerpt and locator | [Evidence](references/object-atlas.html#demo/evidence/full) |
| What was established, and for which subject? | Verdict with scope, result, freshness and supporting facts | [Save receipt](references/object-atlas.html#demo/receipt/full) |
| Which dependencies matter? | Graph with directed edges and selected node details when a list is insufficient | [Relationships](references/object-atlas.html#demo/relation/full) |

These patterns are open to extension. They do not prescribe a component
hierarchy, a protocol taxonomy or a new data model.

## Review an affected view

1. Compare the summary, full view and inspector against the same source.
   Test a newer revision arriving while a previous one is selected.
2. Try missing data, a known empty value and a partial response. Check that
   filters and folding preserve identity, important warnings and action scope.
3. Challenge a conclusion. For example, with 11 source operations affecting
   29 fields and only a group citation, verify both count labels and check
   that no field acquires a fabricated reason. Compare the result with the
   [task and accessibility checks](design.md#design-review).
4. Inspect a trace with durations but no start times. Verify the step order
   and any known parents. Check that the view never invents concurrent
   execution or an overall duration from the individual steps.

Examples cannot authorize implementation or change the
[Workspace Shell requirement levels](workspace-shell.md#requirement-maturity).
