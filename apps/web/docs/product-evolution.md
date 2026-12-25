# WebUI product evolution

The developer, including an AI agent, owns the outcome of the authorized
task from discovery through verification. A rewrite can change how users
work. Every supported user need in scope must still have a destination
unless the product owner has decided to retire it.

These rules govern development and review. The [WebUI and system
contracts](../README.md#documentation) govern product behavior. The user's
request determines which changes are authorized.

## Development responsibilities

Apply these responsibilities to all WebUI work. Scale the effort to the
effect on users and the cost of a mistake. A spacing fix needs a check of
the affected layout. Changing when edits are saved affects every entry
point and recovery path that shares those edits.

### G1. Define the user outcome

Identify what the user needs to accomplish, the object they act on and
the observable result. Use that outcome to judge scope and completion.
For example, opening an editor proves access. A successful edit also
requires the intended value to reach the intended version and remain
available as promised.

### G2. Discover missing requirements

Treat reports and screenshots as starting evidence. Investigate related
behavior, hidden dependencies and failure cases. Recover facts from the
project before asking the user to reconstruct them. Propose improvements
the user may have missed, explain the impact and recommend priorities.
Distinguish confirmed requirements, observed behavior and proposals.

### G3. Exercise independent judgment

Challenge old and new designs when evidence shows a problem. Recommend
the simplest approach that meets the outcome and the governing contracts.
Add a layer, compatibility path or process only when it solves a concrete
problem. Choose methods to fit the risk. No fixed inventory format,
staffing model or review count is required.

### G4. Drive the work within its scope

For a discussion or planning request, investigate, compare options and
recommend a direction. Keep implementation separate until authorized.
Once authorized, derive necessary subtasks, order dependencies, fix
related defects and recheck the result without waiting for step-by-step
direction. Pursue remaining gaps until the agreed outcome is met or a
specific blocker prevents progress. Report independent opportunities
separately.

### G5. Own the complete task

Follow the work across the affected views and services. Account for how
users enter, act, recognize the result, recover and continue. Resolve gaps
within scope even when they occur outside the component named in the
request. Follow the [cross-layer scope rules](../AGENTS.md#scope-and-required-reading)
when a dependency lies outside the authorized work.

### G6. Match claims to evidence

Distinguish implementation, automated checks, rendered inspection and
business acceptance. Identify simulated dependencies, untested behavior
and remaining risks. Follow the [repository verification policy](../../../AGENTS.md#verification).
When manual business acceptance is outside scope, leave it pending and
continue the authorized work.

### G7. Bring genuine trade-offs to the product owner

Resolve routine design and engineering choices independently. Seek a
decision for a change in product direction, loss of a supported capability,
material trade-offs between user needs or irreversible handling of user
data. Explain who is affected, the consequences and the recommended option.
Honor decisions already made. Pause only the dependent work and continue
independent tasks. Changes to protected contracts still follow their
[owning process](architecture.md#owning-references).

## Product evolution rules

Apply the relevant rules when a change reorganizes, replaces, combines or
removes an existing experience. A single page can contain capabilities
with different destinations.

### M1. Identify the kind of change

| Change | What to establish |
| --- | --- |
| Visual refresh | Existing actions, information and feedback remain accessible. |
| Interaction or navigation redesign | Users can find the task, complete it and return with the right context. |
| Rewrite or migration | The replacement carries the supported behavior and connects to the real operations. |
| Merge or split | Each original need has a clear destination, including shared and exceptional cases. |
| Retirement | The agreed capability ends, its dependencies are resolved and retained work stays safe. |

### M2. Recover the baseline

Use the relevant contracts, previous UI, code, tests, history and real
behavior to understand what users could do and why. Look for the reason
behind earlier fixes. Resolve discrepancies against confirmed decisions.
Flag unexplained differences. An old defect creates no obligation to
reproduce it.

### M3. Account for each capability

Track each affected user need to its destination. A capability may be
reused, redesigned, moved, combined, split or explicitly retired. A missing
implementation, an unknown destination and a temporary limitation are
open gaps. Only an explicit retirement decision closes a need without
a replacement.

### M4. Preserve implicit guarantees

Check the conditions that make the action correct. Depending on the task,
these include permissions, object and version identity, initialization,
validation, unsaved work, concurrent updates, uncertain outcomes, retry
and re-entry. Use the [business contracts](business.md#frontend-contracts)
and [state ownership rules](architecture.md#frontend-contracts) for the
applicable guarantees.

### M5. Evaluate the new workflow on its own terms

Users should be able to discover the next action and understand what it
changes without knowing the previous UI. Check added steps, ambiguous
states and new ways to lose work. A change to save timing, confirmation
or decision authority requires an explicit business basis even if the
control keeps its old label.

### M6. Verify the handoffs

Check a complete affected task and a meaningful failure or recovery case
at the verification level authorized for the work. Pay special attention
to transitions between modules and to the state seen after returning.
For example, a user who follows a link from a fixed Review to the current
Draft must be able to distinguish the two versions and return to the
original snapshot even if the branch has advanced.

### M7. Default to one maintained implementation

For an authorized rewrite, the new implementation takes over the task
by default. Parallel editors and version switches are optional. Keep an
older path only for an identified need. Explain who still needs it, how
users recognize which version they are using, how the handoff preserves
their work and when a temporary path can be removed. A supported
historical address can resolve through the
new UI under the [compatibility contract](architecture.md#a-05-supported-and-compatibility-paths).

### M8. Finish the replacement

Once retained capabilities have a working destination, migrate remaining
callers and remove obsolete entry points, duplicate logic and unused
dependencies within scope. Update affected tests and flag any required
documentation changes for [authorized writeback](../AGENTS.md#changes-and-verification). Check
indirect callers such as search, shortcuts, saved links and recovery
actions. Keeping a superseded implementation without a concrete need
leaves the migration incomplete.

### M9. Bound a retirement

Determine which user outcomes the decision ends and which continue
elsewhere. A fully retired feature needs no equivalent screen or action.
Remove its affordances and resolve remaining callers. Check that users
cannot enter a dead end or accidentally trigger a different operation.

### M10. Protect existing work and shared behavior

Retiring a UI does not authorize erasing data, breaking supported history
or deleting services used elsewhere. Verify remaining consumers and the
fate of saved work. For example, retiring a visualization may remove its
controls while a link identifying a historical Commit must still resolve
to that Commit.

### M11. Establish readiness

Explain which tasks the replacement can handle independently, what changed
for users, what was verified and what still depends on the old path.
Distinguish readiness for default use from readiness to delete an old
implementation. A user may already complete the task in the new UI while
a supported caller still needs migration. For full retirement, verify the
agreed removal and the safety of remaining workflows.

Keep task inventories, decisions awaiting review, test results and progress
in work records under the [maintenance policy](architecture.md#verification-and-maintenance).
Write confirmed shared rules once in their [owning document](shared-ui.md#where-a-rule-belongs)
when authorized.
