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
