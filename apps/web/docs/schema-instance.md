# Schema and Instance

## Domain model

A Schema provides the skeleton of an object by defining its fields and
constraints. An Instance gives that skeleton concrete values. The business
contracts call this data Content. Many tickets can share the same Schema.

```mermaid
flowchart LR
    S(("Schema<br/>Ticket fields and<br/>allowed priorities"))
    I(("Instance<br/>Ticket 42<br/>Priority: Urgent"))

    S -->|Defines allowed fields and values| I
    I -->|Can be validated against| S
```

Adding *Urgent* to the priorities available for all tickets changes the
**Schema**. Setting ticket 42's priority to *Urgent* changes that **Instance**.

## User actions and change states

Users can edit either a Schema or an Instance. **Boxes show the state of the
change. Arrows show what the user does.**

```mermaid
stateDiagram-v2
    direction TB
    state "Editor input" as Input
    state "Local changes" as Local
    state "Saved Draft" as Draft
    state "Fixed Review snapshot" as Review
    state "Accepted, awaiting commit" as Accepted
    state "New committed version" as Committed
    state "Rejected, change uncommitted" as Rejected

    [*] --> Input: Edit the object
    Input --> Local: Apply the edit
    Local --> Draft: Save to Draft
    Draft --> Input: Continue editing
    Draft --> Review: Prepare Review
    Review --> Accepted: Review and accept
    Review --> Rejected: Review and reject
    Accepted --> Committed: Commit
```

**Saving to the Draft.** Instance edits become part of the Workspace Draft
when the server acknowledges the save. For a Schema change, users first save
a candidate, preview its impact, then confirm adoption to apply it to the
Draft. [Schema adoption and publication](business.md#b-04-schema-adoption-and-publication)

**From Review to Commit.** Users can keep editing a Draft. Preparing a Review
freezes the selected Draft version, so later edits leave that snapshot intact.
Accepting or rejecting records a Decision. Only a successful Commit advances
the branch. [Local edits and save meaning](business.md#b-01-local-edits-and-save-meaning)
