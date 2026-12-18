# Workspace chat content and interaction

This guide covers the live conversation in [Workspace Shell](workspace-shell.md#live-chat).
The sample workspace runs locally. The existing Workspace can still use
its original assistant flow and read the text of a rich reply.

## Choose a response

Use the lightest interaction that gives the user what they need. A reply
can contain Markdown and at most one structured interaction. The assistant
can request a presentation. The application owns the component, target,
capabilities, version and result.

| User intent | Interaction | Expected result |
| --- | --- | --- |
| “Why did the timeout change?” | Markdown | Answer from available evidence. Read context first when needed. |
| “Where is the timeout?” | Inline link | Name one precise field in the answer. Open its read-only tool on request. |
| “Show the network settings here.” | Preview card | Show a few values from the inspected Draft and offer details. |
| “Change the timeout.” | Input card | Ask for a missing value. Offer grounded options or free text. Let the user edit or undo the answer before sending. |
| “Change only the timeout to 90.” | Action card | Show the verified candidate. A user can inspect the full diff or explicitly save the proposal to the Draft. |
| “Compare this Draft with its base.” | Tool view | Offer a link to the precise comparison. Leave the reading position and active tool alone until the user opens it. |

Avoid duplicate suggestions. Keep common tools in their usual order.
A current, resolved display or actionable proposal may also appear under
**Current work**. Replace that suggestion as the conversation advances.
An open tab keeps its own target. Follow the [layout rules](design.md#workspace-chat-messages)
and [target lifetime](architecture.md#workspace-shell-targets-and-lifetime).

## Assistant and wire format

The [Shell session](../src/hooks/workspaces/useLiveWorkspaceChat.ts) uses
the existing workspace source-chat stream with `message_format: "rich-v1"`.
Requests without that option retain the original behavior. A small,
optional `display_paths` list supplies picker addresses. The server
checks paths against the authorized Draft before including them as hints.
A hint grants no permission and does not select an edit target.

The [assistant policy](../../../packages/api/src/lib/workspace-assistant/policy.ts)
and [capabilities](../../../packages/api/src/lib/workspace-assistant/capabilities.ts)
let the model read first and then choose one terminal interaction.

- `presentWorkspace` may request a preview or tool for a field, Draft content,
  net changes, activity, a recorded action or current review scope. Use
  slash-separated YOps paths for fields and a ledger ID for an action.
  A missing or ambiguous target is unavailable.
- `askClarification` supplies one essential question. Options and free text
  become ordinary user input. They cannot authorize a write.
- `requestProposal` creates a content candidate. The server always requires a
  preview in this profile. It finishes with the card and a text fallback,
  with no extra model call for a save explanation. Exact edits, Schema
  confirmation and direct application are outside this profile.
- Text-only replies need no interaction. A model without tool support can
  answer in text. Never interpret a code fence, raw HTML, model-provided
  button, URL or claim of success as an application command or receipt.

The [shared schema](../../../packages/api-client/src/workspace-assistant.ts)
defines the versioned envelope. Its subject identifies the project, workspace,
Workspace revision, Content revision, Content epoch, baseline digest and
branch head. A validated `display`, `input` or `proposal` block is optional.
A proposal carries only its operation and Transition IDs. Read actual values
and permission from the authorized projection. The [server](../../../packages/api/src/routes/workspace-assistant.openapi.ts)
persists the envelope in `rings.workspace_assistant.richMessage` and emits
the same object in the final `done` event. Streaming text alone has no controls.

## References and recovery

[Markdown references](../src/domain/workspaces/chatReferences.ts) and the
[tool catalog](../src/components/workspace-shell/live/liveTools.tsx)
share read-only navigation with search. Use `#workspace-field=<encoded-path>`,
`#workspace-changes`, `#workspace-review` and `#workspace-reply` for a field,
net change, current review scope and the originating proposal or receipt.
`#workspace-review=<encoded-id>` reads only that fixed snapshot. A failure
to read it never opens a different review.

Sending or retrying a user message requires project edit access. Readers can
inspect an existing conversation and follow authorized read-only references.
Keep unfinished answers and reading position with the conversation. When a
proposal carries a warning about overwriting a later edit, show that warning
in both the chat preview and the full diff.

The [history reader](../src/domain/workspaces/richMessages.ts) keeps old
Markdown readable. A recognized historical operation can supply a reference.
An explicit unknown version, malformed block, inconsistent operation or wrong
scope disables the interaction. Retain the text. Only the latest eligible
turn can offer an answer or save. A verified historical receipt stays readable.

The [proposal controller](../src/hooks/workspaces/useChatProposal.ts)
checks the original operation and fetches the server preview. Follow
[the save contract](business.md#workspace-chat-proposals) for permission,
staleness, retries and receipts. Returning to a different conversation must
never attach the previous response or input to the new target.

## Extend and verify

Prefer another target in the existing catalog when navigation is enough.
A new operation needs its own authorized application command, validation
and outcome. Extend the schema, policy, projection and renderer together.
Keep business decisions outside the shell and tab controls.

- [Provider boundaries](../../../packages/api/src/__tests__/workspace-assistant-loop.test.ts)
  cover mixed calls. [Assistant scenarios](../../../packages/api/src/__tests__/workspace-assistant-scenarios.test.ts)
  exercise persisted output, invalid targets and explicit publication.
- [History tests](../src/__tests__/domain/workspaces/richMessages.test.ts)
  cover legacy and invalid data. [UI tests](../src/__tests__/components/project/WorkspaceRichChat.test.tsx)
  cover interaction, target identity, loss of acknowledgement and stale results.
- For a model evaluation use a disposable workspace and fictional inputs.
  Check the selected interaction separately from the verified data and
  actual Draft result. A scripted response establishes integration behavior
  only. Report any live model observations separately.
