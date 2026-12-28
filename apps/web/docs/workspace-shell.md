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
  PNG of the card. Use **Export State** in State for YAML or JSON:
  **Plain file** holds only your fields, such as a Kubernetes manifest, and
  **Full State** keeps T3X's storage layout and relations.
- Choose **Classic workspace** in the tool picker for Schema settings,
  delivery or the earlier editor. Existing review links open their original
  snapshots.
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

See [navigation and isolation](architecture.md#workspace-shell-navigation).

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

1. Choose **Browse content** to read the draft, your unsaved edits or
   the last commit. If there’s a fixed review, you can also read its snapshot.
   Switch between **Read**, **Structure** and **YAML** on the same version.
2. Use **Edit field** on an editable field, or find it in **Edit content**.
   **Apply edit** keeps the edit local. Switching tabs preserves
   input. When closing an editor, choose whether to apply pending input,
   discard it or keep editing.
3. Open **Changes**. Every change on the draft is in one list, and each row
   says where it is: **Editing**, **Not saved**, **Saved** or
   **In review**. Select the rows you want, then choose **Save selected
   changes**. Unchecked rows stay unsaved. **Edit** on a row
   opens its field.
4. Choose **View receipt** to see what one save recorded.
   **Activity** lists earlier saves, even if later edits cancelled one.

**Discard or reset** separates two decisions. Discarding clears local input
and applied edits, including unchecked ones. Resetting restores all saved
content to the draft base and keeps sources, Schema edits and past reviews.

### Review and continue

Stay in **Changes**. Once nothing is waiting to be saved, its main button
becomes **Prepare review**. That fixes a snapshot for checks and a separate
decision. If a snapshot exists, **Open review** shows that version. **Back to
changes** returns to the list. A newer draft needs a new review.

After a confirmed commit, use the commit link to see that version in
State or choose **Continue on main** to edit again on `main`. Other branches
show their own names. If the branch advanced, **Branch changes** compares
the draft base with the latest commit. Previewing the
comparison leaves the original draft in place. Check any conflicts before
syncing.

### Preview and apply a proposal

**Live replies** show words as they are written. The model can still turn a response
into a tool request, so this text is provisional: a tool step withdraws it, and only
the completed reply is saved. Links to Workspace objects work once the reply is saved.
The assistant answers general questions too. It cannot run code.

**Web search** uses the search built into OpenAI and Claude. The assistant decides when
it needs one, runs at most five for each model call, and links every page it cites.
Web pages are never evidence for a proposal. The provider bills each search. Set
`T3X_ASSISTANT_WEB_SEARCH=false` on the API to turn it off. A model without search
still answers and says when it could not check.

**Calculations** read every row of a table in the attached or selected documents, such
as a CSV or Excel file. T3X does the arithmetic, not the model. Values that are not
plain numbers are left out and reported. The file and the Draft never change.

**Pull requests** can start in chat. The assistant reads the repository's T3X pull
requests and prepares a new one as a card with its title, description and branches. It
covers committed changes only. **Create pull request** sends the person's own request
against the exact commits on the card, so a branch that moved is refused. The card then
shows the live status and links to the pull request, where it is reviewed and merged.

**Public GitHub** needs no setup. Given a link or a repository name, the assistant can read
its README, files, issues, pull requests and commits. GitHub allows about 60 lookups an
hour for each T3X server without a key; reading a file by its path does not count. Set
`T3X_ASSISTANT_GITHUB=false` on the API to turn GitHub off.

**Private repositories and changes** need a key that each person can add in
**Settings > GitHub**. The assistant can then also prepare an issue, a comment, or a pull
request with small file edits as a card. The button on the card sends exactly what the
card shows, once, as that person, through GitHub's MCP server. File edits go to a new
branch, and each one must still match the file. If GitHub does not confirm a change, the
card says so and never sends it again. The assistant cannot merge, and agents cannot use
a person's key. Text from GitHub is never evidence for a proposal.

**Reviews** is the repository tab for everything that needs a decision. It lists each
prepared draft and each pull request, with who made it and its status. **Pull requests**
inside that tab keeps their search and filters. A draft appears there once someone or
an AI app prepares it for review. Its review is a fixed copy, so later edits to the
draft do not change it. **Run** lists checks and runs. Searches and links to older
review records still work there.

**A reply with a proposal** has two parts. The assistant first explains the proposal and says
which part of the request it left out. A short card follows with the change's name
and one line for each field. The full red and green values open in the tool panel.
If the panel is already open, a new proposal shows there without taking focus. It
does not replace a field that is being edited, and a closed panel stays closed. The
card has a blue border while its proposal or receipt is showing.

**The panel's navigation** holds the fixed places: Content, Edit, Changes, Activity
and Branches. Changes shows how many fields differ from the last commit. Tabs hold
only what is open, and a proposal's tab uses the same name as its card in chat.

**Proposal preview** lists each change with its place and value. Proposals with
more than eight changes start with totals for each object. Open an object to
compare values, then select a field to see its complete value and exact path.
At the end of a long group, **Show 8 more** reveals the next batch. The
button shows how many fields are left.

Choose **Apply to draft** in chat or in the preview. Both save the **whole
proposal**, including collapsed groups. Switching chats keeps the original
preview open for reading. Only the current verified proposal can be applied.

For example, saving a timeout change from 60 to 90 seconds updates the
Draft and the open **Changes** list. The earlier proposal keeps its original
range. The Commit stays unchanged.

### Check a receipt

A save has one **Receipt**, whether it came from chat, the editor or
Activity. Choose **View receipt** after a save, or **Check receipt** on an
earlier proposal. It shows the [confirmed outcome](business.md#workspace-chat-proposals)
and what changed. Expand **Recorded action** for version numbers and identifiers.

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
Results cover local changes, saved changes and matching commits on this branch.
Choose a commit to see its full comparison, or a card for the selected
action. **Share this version** opens a share card for that commit.
Selecting a result opens it in place or returns to its existing tab.
Escape cancels the picker.

The default layout is **Two cards**. Choose **Appearance** in the tool picker
to try another layout. Live chat remembers the layout you apply.

### Map of functions

Each function has one card. Extend the card that owns the job before adding
another one, and link to it from the others.

| Card | Its one job | Status it shows | Links to |
| --- | --- | --- | --- |
| Changes | Take every change on the draft from edit to commit | Editing, Not saved, Saved, In review | Edit content, Receipt, Branch changes, Discard or reset, the base commit |
| Edit content | Change one field | Editing, not saved | Changes, Browse content |
| Browse content | Read one version as Read, Structure or YAML | Draft, unsaved edits or last commit | Edit content |
| Proposal preview | Read a whole chat proposal before it is applied | Proposed, Earlier proposal | Changes |
| Receipt | Show what one save recorded | Saved, No save recorded, Receipt unavailable | None |
| Activity | List every save on this draft | Saved, by time | Receipt, Changes |
| Version history | Read committed versions and what each changed | Committed | State, Share card |
| Review | Read the fixed snapshot a chat message links to. It cannot decide. | Its recorded decision | None |
| Branches | Switch or create a branch | Current branch | None |
| Branch changes | Bring a newer branch commit into the draft | Conflicts, ready to sync | Changes |
| Discard or reset | Drop local edits, or return the draft to its base | What will be lost | Changes |
| Share card | Share one committed version | Committed | State |
| Appearance | Choose the layout | Preview, applied | None |

**Current work** in the picker shows the next step, such as **Changes · 2 not
saved**. Repository-wide pages remain available in repository navigation.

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
