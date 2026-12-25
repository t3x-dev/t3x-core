# WebUI design references

Open the HTML files locally from a checkout. A repository viewer may show
source. Use fictional data only. These standalone examples run without a
server and sit outside the shipped WebUI.

## Workbench

[Open the Workbench demo](workbench-demo.html) to compare a complete task
with the proposed design. The sample repository is `checklist-engine`.
The sample cites `bc4502e49` as its UI reference. Keep it as a stable
point of comparison. Replace it when the intended experience changes enough to
warrant a new baseline.

- **State** — Open **checks** in Overview. Compare how quickly a reader can
  locate the field, read its value and return to the index. The sample
  associates dates with a fixed set of fields. A real last-modified label
  needs history for that field.
- **Workspace** — Follow the regression report from the conversation to the
  failed case. Compare what stays visible beside the report and what takes
  another click to inspect. The conversation, results and actions are
  simulated. Copy and download controls can write sample output to the
  clipboard or a local file.

Use the [design review](../design.md#design-review) to judge improvements.
For example, the State sample omits **Export State**. A design that groups
version actions can preserve the [exact export](../business.md#review-history-and-export)
without adding another prominent button. Sample controls do not establish
feature availability, permission or approval to build a
[Workspace tool](../workspace-shell.md#requirement-maturity).

## Object Atlas

[Open the Object Atlas](object-atlas.html) for examples of the
[recommended patterns](../object-rendering.md#recommended-patterns-should).
Use the sidebar to search by object or source file. The sample commentary
is in Chinese. **Inline** and **Full** show two levels of detail.

- [Field changes](object-atlas.html#demo/diff/full) — Compare 29 fields
  with 11 source operations. Inspect the last assertion list.
- [Trace](object-atlas.html#demo/trace/full) — Compare the step hierarchy
  with the separate evaluation result.
- [Save receipt](object-atlas.html#demo/receipt/full) — Select **Save
  unconfirmed** and switch to **Inline**. The same proposal and uncertain
  outcome should remain visible.

The atlas is a selection of reading tasks. It makes no claim to cover
every domain object or state. Its source links point into the local
checkout for investigation. Check the data and callers before reusing a
component. A proposed extraction or component boundary stays
[pending](../object-rendering.md#how-to-use-the-guidance) until evaluated.

The two files use independent fixtures. Matching short IDs do not connect
their histories. When a sample conflicts with a contract, follow the
[owner of the rule](../shared-ui.md#where-a-rule-belongs) and correct the
sample. Keep examples illustrative and update the guide only for confirmed
changes to shared expectations.
