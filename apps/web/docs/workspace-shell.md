# Workspace Shell

Open **Workspace** in repository navigation. Chat opens on `main` unless
you selected another branch. On other branches, select the branch name
in the status bar to switch.

## Start from State

- **Propose change** opens your private draft on the inspected branch.
  Check the draft base next to **Back to State**. It can differ from the
  version you were reading. A selected field opens when it has one match
  in the draft. **Back to State** returns to the original commit and field.
- **Version actions → Open share card** opens the committed version, even
  without a draft. Use **Copy card link** to send the preview to someone
  with access. **Download card** offers an HTML file with full data or a
  PNG of the card. Use **Export full State** in State for YAML or JSON.
- Choose **Classic workspace** in the tool picker for Schema settings,
  delivery or the earlier editor. Existing review links open their original
  snapshots. The optional sample uses local data.
- In **Workspace**, you choose which applied edits to save. **Classic
  workspace** automatically saves applied manual edits to its private
  draft. Check your saved changes before switching editors.

## Switch or create a branch

Choose **Open tools → Branches**. If a tool is already open, use **+ → Branches**.

- Select a branch to switch immediately, or type its exact name and press
  **Enter**. Each branch keeps its own Draft.
- With edit access, type a new name in the same field and press **Enter** to
  create the branch and switch to it. **New branch** focuses the field.
  The new branch starts at the current branch's latest Commit. Uncommitted
  edits stay on the original branch.
- With a partial match, the create option appears first if you can edit.
  Use **↑** and **↓** to select an existing branch. **Esc** clears the field.
- **Tags** shows searchable, read-only examples only.

For a walkthrough, choose **Sample data** in **Branches**. **Back to chat**
returns to the live conversation and discards the local example. See
[navigation and isolation](architecture.md#workspace-shell-navigation).

## Live chat

With no conversation to resume, type directly in the blank chat. **Task list**
and **Meeting notes** fill in an editable message. They never send it.

**Open tools** shows the full directory before the first message. With no
Draft yet, **Browse content** reads the selected branch's committed version.
Choose **Edit content → Start editing** to start a private Draft without
sending a message. The first **Send** also prepares a Draft if needed.
If existing edits need importing, confirm the import, then send when ready.
The conversation enters history when the first message is saved.

- Sending a message saves it in the selected workspace. Choose an available
  model in the composer. A model without tool support can still reply in text.
- Ask to inspect a field or compare the saved Draft with its base. A link,
  preview or **Current work** suggestion opens the same read-only target as
  the tool picker. Open tools stay on the versions you inspected.
- For a missing decision, select an option or type an answer. You can edit
  the composer or choose **Undo answer** before sending.
- Request a content change. Check the totals for the whole proposal, then
  choose **View diff** to inspect its details alongside the conversation.

### Edit and save selected changes

1. Choose **Browse content** to inspect the saved draft, working copy or
   base commit. If there’s a fixed review, you can also read its snapshot.
   Switch between **Read**, **Structure** and **YAML** on the same version.
2. Use **Edit field** on an editable field, or find it in **Edit content**.
   **Apply to working copy** keeps the edit local. Switching tabs preserves
   input. When closing an editor, choose whether to apply pending input,
   discard it or keep editing.
3. Open **Save changes**. Compare the values, select the edits you want,
   then choose **Save selected changes**. Unchecked changes stay in the
   working copy. Input still in the editor stays out of this save.
4. Choose **View save receipt** for the result and original Content
   revisions. **Activity** lists individual actions. **View changes**
   compares the saved draft with its base, even if later edits cancelled
   an earlier change.

**Discard or reset** separates two decisions. Discarding clears local input
and applied edits, including unchecked ones. Resetting restores all saved
content to the draft base and keeps sources, Schema edits and past reviews.

### Review and continue

Open **Review scope** after saving or discarding local edits. Verify the
saved content and Schema. **Prepare fixed review** creates a snapshot for
checks and a separate decision. If a snapshot exists, **Open fixed review**
shows that version. A newer draft requires a fresh look at its scope.

After a confirmed commit, use the commit link to see that version in
State or choose **Continue on main** to edit again on `main`. Other branches
show their own names. If the branch advanced, **Branch changes** compares
the draft base with the latest commit. Previewing the
comparison leaves the original draft in place. Check any conflicts before
syncing.

### Preview and apply a proposal

**Proposal preview** lists each change with its place and value. Proposals with
more than eight changes start with totals for each object. Open an object to
compare values, then select a field to see its complete value and exact path.
At the end of a long group, **Show 8 more** reveals the next batch. The
button shows how many fields are left.

Choose **Apply to draft** in chat or in the preview. Both save the **whole
proposal**, including collapsed groups. Switching chats keeps the original
preview open for reading. Only the current verified proposal can be applied.

For example, saving a timeout change from 60 to 90 seconds updates the
Draft. An earlier comparison keeps its original range. The Commit stays
unchanged.

### Check a proposal receipt

Choose **View save receipt** after a save, or **Check receipt** on an earlier
proposal. **Proposal receipt** shows the [confirmed outcome](business.md#workspace-chat-proposals)
and the original Content revisions. Expand **Recorded action** for identifiers.

- **No save recorded** means the lookup found the proposal without a saved
  action. **Check again** only reads its status.
- **Receipt unavailable** means the lookup could not verify the outcome.
  Retry the lookup to check the original proposal.

### Recover a save

- **Save unconfirmed** means the result is still unknown. **Check save
  status** looks up the original request without writing. **Retry same
  save**, when available, resubmits that request with the same identity.
- **Draft not saved** means the server refused the change. Check the reason
  and **Error details** before correcting the edit or requesting a new proposal.
- If a confirmed save is followed by a failed read, use **Refresh draft**.
  This reloads the draft and preserves the receipt for the original save.

### Add files

Open **Files and sources** with the paperclip.

- **Attach to message** adds files or images to the current message. You can
  also paste or drop them into the composer. Remove an attachment before
  sending to leave it out.
- **Add to workspace** uploads one document for reuse. Select or clear
  existing **Workspace sources** in the same menu. These selections use the
  project's import pins. The number beside the paperclip counts selected sources.

### Follow a reply

Expand the activity indicator to inspect the steps reported by the assistant.
**Stop reply** stops generation. If message delivery is uncertain, **Retry message**
reuses the request and uploaded files. **Return to input** is available only
when the message is known to be unsent or rejected.

Select the model name to search models or change the provider, reasoning
effort, context or speed. The classic workspace shares the model selection.
The proposal mode icon selects **Source only**, **Guided** or **Recommend**
for this workspace.

### Organize conversations

Each branch remembers the last conversation in this browser tab. With no
saved selection, Workspace opens the most recent unarchived conversation
on that branch. **New chat** opens a blank composer on the same Draft.
An empty chat leaves no history entry. Find local messages under **Unsent**
or in their folder. Text and attachments stay with that chat when you switch.

Open **Conversations** to search the current branch. Use the menu beside
a chat to rename, move or archive it. Open **Archived** to restore it.
**Delete** permanently removes the named conversation after confirmation.
**Discard unsent chat** clears that local conversation. Your saved draft stays intact.

Create a folder with **New folder** and use its **+** to start a chat there.
A folder can be pinned, renamed or removed. Removing it keeps its chats.

## Find a tool

Start in chat. A message reference opens the object it names. **Open tools**
restores the last tool or opens **Choose a tool** if there are no tabs.
Use **+** to return to the picker. Search by object, field, value or version.
Compare local changes, saved changes and matching commits on this branch.
Choose a commit to see its full comparison, or a card for the selected
action. **Share this version** opens a share card for that commit.
Selecting a result opens it in place or returns to its existing tab.
Escape cancels the picker.

The default layout is **Two cards**. Choose **Appearance** in the tool picker
to try another layout. Live chat remembers the layout you apply.

| Tool | What to look for in the sample |
| --- | --- |
| Browse content | Read, Structure and YAML show the same selected version. |
| View changes | Compare field values between two versions. Each comparison range has its own tab. |
| Edit content | Apply valid input to the working copy. The saved Draft stays unchanged. |
| Save changes | Select applied changes to save. Unselected fields remain local. |
| Activity | Inspect an operation, its receipt and the versions it involved. |
| Version history | Inspect committed versions and their differences. |
| Review and submit | Check the full Draft against its base, then confirm a fixed snapshot in the same card. |
| Appearance | Preview a layout, apply it to the sample or cancel to restore the last applied layout. |

**Current work** depends on the task. For example, after saving the last
local change, **Save changes** leaves the picker. Its open tab still shows
the result. Repository-wide pages remain available in repository navigation.

## Trace one change

In **Network settings**, open the Draft and local changes from chat.
The [sample](../src/components/workspace-shell/examples/network.ts) starts
with a 30-second timeout in Commit A, 60 seconds in Draft revision 7 and
90 seconds in the working copy. Review S1 captures revision 7.

1. In **Edit content**, set **Timeout** to 120 seconds and **Max retries**
   to 5. Choose **Apply to working copy**.
2. In **Save changes**, select only **Timeout** and choose **Save selected changes**.
   The sample Draft now has 120 seconds and 3 retries. The working copy
   still has 5 retries.
3. Save the remaining field. In **Activity**, the last save shows just the
   retry change. **Review and submit** compares the selected saved Draft
   with Commit A, including the earlier timeout change.
4. Choose **Prepare review**. Check the snapshot identity before confirming.
   **Back to scope** leaves it unconfirmed. A simulated confirmation adds
   an activity record. S1 still shows 60 seconds and Commit A still shows 30.

The [edit stages](business.md#b-01-local-edits-and-save-meaning) and
[review identity](business.md#b-03-the-version-being-reviewed) explain which
values can change at each step.

## Scope a tool change

Start with the action a person wants to complete. Keep supporting controls
such as copying a path inside the card. A task that needs its own inspection
or decision can have a separate card. Use the [layout guide](design.md#workspace-shell-layout)
to place it and the [component map](shared-ui.md#workspace-shell-example)
to find shared controls, entry points and tests.

### Requirement maturity

For Workspace Shell work with AI, assess requirement maturity per action.
Approval of the shell alone leaves each tool's business scope open.

| Level | What is known | Next step |
| --- | --- | --- |
| R0 · Direction | Desired direction | Identify the problem and goal. |
| R1 · Problem | The user's difficulty | Define the need and scope. |
| R2 · Requirement | The capability the user needs | Choose a design and interaction. |
| R3 · Design | How the action should work | Specify edge cases, acceptance criteria and implementation steps. |
| R4 · Task | Work, approach and completion criteria | Implement and verify. |

At R0–R2, people define the requirement and scope. AI can organize evidence
and questions. It cannot promote an item on its own. AI implementation
requires both an R3 or R4 decision and authorization for that scope.
