# WebUI Design Principles

Apply these principles when designing, changing, or reviewing a WebUI surface.
They describe the expected design for affected areas. This repository is the
only source for the design: rules live here, values in the style files they
link to, and the live examples at `/dev/ui-components` in development. The
[architecture](architecture.md) and [business contracts](business.md) govern
what the UI can do and what its states mean. For an object shown across
views, follow the [object rendering guide](object-rendering.md) to preserve
the facts while adapting its presentation.

## 1. General principles

- **Start with the task.** Identify what the user came to read, compare, edit,
  or decide. Give that work the main content area and place key controls near
  the objects they affect. On narrow screens, protect the primary task and give
  secondary panels a discoverable entry.
- **Make the reading order clear.** Use alignment, grouping, spacing, and type
  to distinguish content, evidence, actions, and metadata. Keep time, counts,
  and secondary controls subordinate to the information needed for the task.
- **Protect the user's attention.** Default to clear labels, short rows, and
  actionable status. Omit prose that repeats what the interface already shows.
  Keep long explanatory blocks off the default workbench surface. Use a
  tooltip for a brief supplementary hint and an explicit disclosure for
  optional details or examples. Keep essential instructions, decision
  evidence, risks, and recovery visible at the point of use. Long-form
  content such as a README has its own reading region.
- **Keep names and controls consistent.** Use the same label and interaction
  for the same concept across views. Show the current location and make page
  destinations, filters, and view switches recognizable. Follow the
  [navigation rules](architecture.md#url-and-navigation-rules).
- **Make state and consequences visible.** Each task-facing read or write
  identifies its object and version where applicable. Name an action's scope.
  Design loading, confirmed empty, unavailable and stale read states where
  they apply. For writes, distinguish not sent, in flight, refused, outcome
  unknown and acknowledged. A failed refresh does not make retained data
  current. A lost write response does not prove success or failure. Keep usable
  input and confirmed outcomes visible near the affected content. Offer only
  supported recovery actions; when none exists, say so. Follow the exact
  [read and refresh](architecture.md#a-02-read-refresh-and-invalidation) and
  [write outcome](architecture.md#a-03-write-acknowledgement-and-recovery)
  contracts; use the [failure and recovery feedback](business.md#b-05-failure-and-recovery-feedback)
  contract for its covered workflow.
- **Keep controls stable and usable.** Hover, loading, and count changes should
  preserve the position of nearby controls. Let content reflow for long
  labels, text enlargement, and small screens. Keep key content and actions
  available to keyboard and touch users.

## 2. T3X product character

T3X is version control for structured state. Design around the user's task
and the object or version it concerns. Help users inspect what changed, what
was verified, what was decided, and what entered history. Use task-oriented
projections and introduce protocol terms where they help explain the work.
Follow the [product frame](../../../AGENTS.md#project-frame).

- **Precise and trustworthy.** Distinguish draft, verification, decision, and
  commit. For example, a Review can show that a check passed and a decision
  is pending at the same time. Preserve failed findings when an authorized
  override is recorded. Follow the [Review contracts](business.md#review-history-and-export)
  and [check scope rules](business.md#b-07-check-scope-and-readiness).
- **Direct and calm.** Keep the main task easy to resume and the evidence
  needed for a decision visible. Give secondary technical detail a clear way
  to expand. Use concise labels that identify the action, such as **Save
  draft**, **Verify**, or **Commit**.
- **Easy to enter.** Let navigation show where the user is and what is
  available. Introduce an unfamiliar page through its primary task or
  [empty state](#empty-states). Use a skippable, reopenable walkthrough
  when a task genuinely needs sequential instruction.

### One look everywhere

The app, t3x.dev, the docs and the GitHub pages are one product. These rules hold
for all of them.

- **The change is the subject.** Show its place, the value before, the value after
  and the exact words that led to it. Do not describe what the page can show.
- **A person agrees.** Name who gave a value and who committed or merged it. AI proposes, and
  its note never looks like the source.
- **Black, white and gray first.** A color answers one question: added, removed or
  waiting for a person. A page that needs a legend for its colors has too many.
  The posters on Discover are artwork and keep their own colors. No working page
  copies them.
- **Words are about the change, never about the person.** Nobody approves, rejects or
  disapproves the work of someone else. A pull request goes in as a whole. A tick says
  `Reviewed`, and only a conflict needs a choice: `Use change` or keep the branch. A
  reviewer merges, writes a comment or closes the pull request. The author answers
  with a new commit. Where a step is the same as on GitHub, use the word of GitHub.
- **An answer has a color.** A reviewed change is green, and one that is not used is
  red in the count only. The button that moves the work on stays black.
- **One next step.** A page that waits for a person says where the work stands in one
  line, with one black button beside it. Amber waits, green is ready, red needs a
  repair. The way out, such as closing a pull request, stands at the end of the page
  and asks once more.
- **A merge shows both branches.** The branch that gives stands before the arrow and the
  branch that takes stands after it, wherever a merge can start. The button only says
  “Merge”, and the question says which branch changes and which one stays as it is.
- **White cards on light gray.** Thin lines, a quiet name at the left and the value
  at the right. Do not decorate with a frame, a shadow or a tint.
- **Blocks are the ornament.** They come from the logo. A block that counts stands
  for one real thing, such as a check or a change.
- **Two typefaces.** Geist in the app and for all reading. Mona Sans is for the
  large headings outside the app.
- **Few words.** Change, draft, review, commit. Use the same word for the same
  thing on every page.
- **Show the real product.** A picture on the website or on GitHub comes from the
  running app with sample content. Replace it when the look changes.

Three things keep a design inside these rules:

1. **Start from a part that exists.** Find it in [shared UI](shared-ui.md) and
   change the real page. Do not draw a separate mock-up of a product screen.
2. **Let the tests refuse drift.** The
   [style check](../src/__tests__/visualTokenContract.test.ts) fails on new fixed
   colors, corners outside the scale and more small text.
3. **Compare before asking.** Put a picture of the running page beside the page it
   should match, on a desktop, on a phone and in dark mode.

### Information architecture

Organize pages by task. Place actions with the objects they affect. Use the
selected version and the user's permissions to decide which actions to offer.
Apply these rules when adding, moving, combining, or removing entry points.

#### Choose the destination

Give a task its own page when people need to open it directly, work across
several objects, or come back to it independently. A page can be reached
from a related task, as History is from State. The questions below guide
placement without prescribing a row of navigation tabs.

| Destination | Primary question |
| --- | --- |
| State | What does this committed version contain? |
| History | Who changed what between these versions, and when? |
| Schema | Which definition and constraints apply to this field? |
| Workspace | Which edits are local, which are saved, and what am I reviewing for commit? |
| Run | What ran, what was checked, and where did it fail? |
| Pull requests | What would merging these changes do to the target branch? |
| Community | What do people ask or doubt here, and who takes part? |
| Settings | How do I manage repository configuration and access? |
| [Explore](explore.md#e-01-public-project-introduction-and-navigation) | Which projects and published works can I discover and read? |

Use a [Workspace tool card](workspace-shell.md#scope-a-tool-change) for one
action that fits beside the conversation. Use an inspector for details
that depend on the current selection. For example, show a failed check on a
card, open Run to investigate it, and show the selected case's evidence
beside its result.

#### Decide what stays visible

Give the main area to the content or decision. Keep the relevant
[object and version](business.md#b-02-object-and-version-labels), scope,
risks, and blocking findings visible where the user acts. Group related
metadata in one place. A full log can open on demand while the failed check
and its consequence stay visible. An infrequent action can move into a named
menu on its object. For example, **Export State** belongs to the selected
[committed version](../../../docs/architecture/state-export.md), even when
the reader has filtered the tree to one field.

#### Preserve context and capabilities

- **Switching views.** Keep the same version, field path, and comparison
  endpoints as applicable. Search changes the results, expansion reveals
  children, and selection determines what the inspector explains. Label
  [partial representations](business.md#b-06-content-representation-and-consistency)
  and make their omissions clear.
- **Reopening a view.** Apply the [selector preference rules](architecture.md#selector-preferences).
  Make restored filters visible and easy to clear, including when they hide
  every result.
- **Changing tasks.** Name the destination and pass only the context it
  accepts. A repository-wide Run list has no branch filter. On return,
  restore the source selection, filters, reading position, and focus where
  still valid. Keep a pinned version selected when the branch advances.
  If the exact target is unavailable, explain the limitation and offer a
  supported way back. Follow the
  [navigation rules](architecture.md#url-and-navigation-rules).
- **Taking action.** A link locates an object. Check access and require an
  explicit action for a change. Keep the
  [outcome and recovery options](architecture.md#a-03-write-acknowledgement-and-recovery)
  with the affected object, including when the outcome is unknown.
- **Removing an entry point.** Map each existing capability to its new
  location, eligible users, prerequisites, and return path. Check that a
  user with the same access can still find it and act on the same object
  and version. Keep the entry until that holds or the capability is
  explicitly retired. Check unavailable states and
  [supported older links](architecture.md#a-05-supported-and-compatibility-paths).

#### Design references

Start with the [Workbench demo](references/README.md#workbench) for reading
order and navigation. Use it as a comparison point. Improve the layout and
interaction where the task benefits. Adapt examples to real data,
permissions, and T3X contracts. Account for supported actions even when
the demo omits them.
Use the following patterns to resolve specific design questions.

| Reference | Application in T3X |
| --- | --- |
| [GitHub permanent links](https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files) | Distinguish a link to a moving branch from one to the exact version being read. |
| [lakeFS data versioning](https://docs.lakefs.io/guides/version-data/) | Make snapshots and comparisons easy to reach from data browsing. Keep private Workspace identity separate from the shared branch. |
| [HCP Terraform saved plans](https://developer.hashicorp.com/terraform/cloud-docs/workspaces/run/modes-and-options#saved-plans) | Surface changes that invalidate a planned action. In T3X, retain [stale evidence](business.md#b-07-check-scope-and-readiness) with its original version and block its reuse for a new decision. |
| [Confluent schema comparison](https://docs.confluent.io/cloud/current/sr/schemas-manage.html#compare-schema-versions) | Open the definition bound to the inspected field and identify both versions when comparing definitions. |
| [GitLab diff versions](https://docs.gitlab.com/user/project/merge_requests/versions/) | Show which comparison a reviewer saw and which changes subsequent updates introduced, when the evidence supports it. |

## 3. Visual and interaction standards

### Page structure

Give the header responsibility for page identity, scope, navigation, and
page-level actions. Group task content below it. Put feedback and tools that
apply to one module next to that module. Use a shared content alignment for
page regions, with a max-width where the task benefits from it. Full-width
backgrounds can extend past those alignment lines.

For the shared [App Header](../src/components/layout/AppHeader.tsx), mount one
header in the layout or page that owns its navigation context. The top row
always shows the T3X brand. Supply the current location, navigation and actions
from that surface. A namespace or repository can add a second navigation row
for its views.

On public Explore pages, visitors see Discover, Sign in and Create
account. Ordinary sign-in and registration keep those destinations, identify
the current form and link the brand to Discover. Agent authorization keeps
its focused account entry and original return destination. Signed-in Explore
pages offer Your repositories and account actions. Apply the same audience
rules to links in the page body. Repository creation belongs to the surface
that can offer it to the current user.

Both rows span the available width with the same horizontal inset (28px on
desktop, 16px at 760px and below). The top row has a 64px minimum height and
can wrap. The body chooses its width independently. When checking navigation
between pages, compare the brand position and right inset at the same viewport
width, including on pages with scrolling content.

### T3X art

[T3XArt](../src/components/art/T3XArt.tsx) is the one picture that T3X draws:
the logo in glass. Three blocks stand together, and a bright one waits outside
its place, like a change that waits for a decision. When the step succeeds, it
moves home.

- Use it where someone comes in or connects something: sign in, create account,
  the first address, an invitation, the approval of an outside app, and the top
  of Discover. Do not use it on working pages or as the picture of a project.
- The blocks never change. A campaign in
  [artTheme.ts](../src/domain/artTheme.ts) changes the light and the ground, or
  puts one word of up to six characters in the bright block. Set `currentArt` to
  use it on every page. `/dev/ui-components` shows all of them.
- It is decoration, so the words beside it must be complete without it. It does
  not move when the person asks for less motion.

#### What only T3X can do

On a working page the small logo with its bright amber block marks the one thing
other tools cannot show: a value that T3X can follow from the exact words to the
person who merged it.

- Show it in the footer of a [value story](../src/components/changes/ValueStory.tsx),
  only when the words, the author and the merge are all on record. A missing part
  means no logo. Do not use it as a seal of truth: the source keeps its own **Not
  verified yet**.
- Draw it with `<T3XMark size={16} bright />`, always the whole logo with graphite
  text beside it. Never use the bright amber for text, a tint, a border or a button.
- It is not a status. A changed or waiting value uses the darker amber, always with
  **~**, an arrow or a word. A plan or an upgrade has no color.

### Lists of work

Repositories, Reviews, pull requests, State and History share one layout. Build it
from [`PageLayout`](../src/components/page/PageLayout.tsx), so every page reads in
the same order:

1. **Title line.** The page name, one status when it has one, and one main action
   at the top right.
2. **Numbers.** Up to four, and none on State, Reviews or History, where the list itself answers. Draw a number over time as small bars, one for each day.
3. **List.** Five columns with the same widths on every page: name, value, who or
   where, status and time.

- **Show the value first.** A row shows the real value, such as **A$4,700**. Do not
  describe that something changed when the row can show what it is now. A short
  update shows both values, such as **1900 → 1850**.
- **Use one status and five words.** Draft, Needs decision, Blocked, Ready and Done.
  Leave the column empty when nothing needs attention. Do not add other tags.
  Each word has one look: gray, amber, red, solid graphite and green, in that
  order. Ready looks like the main button because a person can go on.
- **Say an outcome in the value column.** Changes requested, replaced and closed items did not
  finish as planned, so they do not use Done.
- **Open details in place.** Pressing a row opens its details under it. Put
  explanations there. Write a sentence only when something is blocked or broken.
- **Use one time format.** Relative for the last day, then a date. The full time is
  the tooltip. `When` in [shared components](../src/components/shared/When.tsx) shows
  it, in lists and in details.
- **Name a commit once.** Its recorded message comes first. Without one,
  `useCommitTitle` names it by what it changed, as Reviews does.
- **On a phone, use two lines.** Name and status, then value and time.

The page of one Review keeps the title line and the numbers. The change takes the
place of the list, followed by one line for its checks, which opens by itself only
when a check failed. The title is the name of the change, and that name and its
count are the same on every page and in chat.

See it at `/dev/ui-components` in development.

### Responsive page spacing

Center the body in the space left after persistent navigation. Measure that
pane before scrollbars consume space. Use the [shared spacing variables](../src/app/globals.css)
for every appearance. Give one region responsibility for the outer margins
so that nested panels only add their own internal padding. Use
`data-page-frame` for centered content or `--page-reading-inset` for the
horizontal padding of a full-width region. If the page scrolls inside a
fixed shell, put `data-page-scroll` on the scroll region around the frame.
Reserve equal scrollbar space on both sides.

- **Reading and browsing.** State, Schema, History, Run, pull requests,
  Community, settings, Explore, repository lists, source evidence, evaluation
  reports, invitations and shared results use a 1220px maximum.
  Reserve 2.5% of the pane on each side, clamped to 16–32px. Once the body
  reaches the maximum, divide the remaining space equally between the sides.
  Align page headings, filters, content and footers to the same edges. A
  settings sidebar is part of that body. Keep card columns stable on short
  result pages.
- **Short forms.** Use the same margins and allow a narrower centered column
  for a single task, such as the 760px repository creation form.
- **Editing and comparison.** Canvas, side-by-side Diff and Workspace can use
  the available pane width. Keep horizontal overflow local to the editor, table
  or comparison that needs it.

Use 12–16px between adjacent sections and 16–24px above the first heading
where the page owns that space. Let available width drive wrapping and
column changes. For example, State Overview places its information sidebar
below the index when the body is 800px wide or less.

For a spacing change, compare the outer edges at the same width across
affected views, including short and scrolling content. A 1539px pane leaves
159.5px on each side, a 960px pane leaves 24px and a 390px pane leaves 16px.
Check the relevant narrow layout for clipped controls and page-level overflow.

### State page layout

For State, keep Header above the scroll region and place Content inside it.
Overview and Structure share the same Header and alignment. Keep the header
stable at a given width across view, loading, and error states. Put State
notices in Content. At narrower widths, let the header reflow.
[State scroll region](../src/components/project/StatePageFrame.tsx)

- **Overview answers what is here and what changed last.** One line names the last
  commit. Each file shows the value that changed last, who changed it and when. An
  amber square marks a file that changed since this person's last visit.
- **Structure opens one file at the value that changed last.** Its story is at the
  side, and on a phone it opens under the value.
- **Say only what needs attention.** A draft or a failed check gets one thin line. A
  check that passed gets none. State has no number band and no status column.
- **The number on Reviews counts what waits for a person.** Only people who can
  decide see it, and it goes away at zero.

### Workspace Shell layout

The chat fills the page, as in the chat products people already use. The list of
chats stands at the left edge and starts open. One line above the chat holds its
name, the branch, sharing and the draft. Messages and the message box share one
column of up to 768px. The [panel](workspace-shell.md#use-the-panel) opens beside
the chat and uses the remaining width. Preserve user-adjusted pane sizes. When the
inner width is 720px or less, the panel covers the chat until it is closed.

The chat is the navigation. A panel shows one thing at a time, with a name, one
status and one main button. Do not add tabs, a rail or a menu of tools to it.
Show **Back** only when the person went deeper. An incoming reply keeps a closed
panel closed and preserves the reader's place. Show the branch name above the
chat as the way to [switch branches](workspace-shell.md#switch-or-create-a-branch).
Put the [identity needed for a decision](business.md#b-02-object-and-version-labels)
with the affected object.

When the panel closes, restore focus to the message link that opened it if it
is still visible, or to **Draft** otherwise. Follow the
[state lifetime rules](architecture.md#workspace-shell-targets-and-lifetime).

### Workspace chat messages

Choose the [lightest interaction that completes the task](workspace-chat.md#choose-a-response).
Keep a short explanation next to the value, question or action it concerns.
Show the object and version before its details. Put the main action at the
lower right of an action card. A simple answer needs no tool suggestion.
Receiving a card leaves the open tab, layout and keyboard focus alone.
Only an explicit selection opens a tool or inserts an answer. Keep an
unavailable reference and its explanation with the original message.
Under a message, show only what can be done with it, such as copying. The newest
reply shows it at once, and earlier ones when a person points at them.

### Interface language

Use English for product text in shipped views. Apply the same terminology to
navigation, titles, buttons, field labels, placeholders, tooltips, accessible
names, confirmations and feedback. Preserve user content, proper names, exact
identifiers and source evidence in their original language.

- **Name the task once.** Use sentence case and short, familiar words. Prefer
  one to three words for a routine label. Add the object, version or consequence
  when omitting it would change the decision. Use the visible label in the
  accessible name. Disambiguate repeated controls with their target.
- **Keep one name per meaning.** Reuse the destination title in menus, search
  results and tabs. Keep synonyms as search terms. Use a verb for an action
  and a result for a confirmed outcome. Follow the
  [object vocabulary](business.md#vocabulary-and-identity) and
  [save meanings](business.md#b-01-local-edits-and-save-meaning).
- **Write for scanning.** Lead with the result or missing requirement. Use
  one short sentence if the label needs context. Turn repeated points into
  aligned rows or a list. Keep independent tasks in their own modules. Move
  optional background behind a disclosure while keeping risks, recovery and
  required decision evidence visible.

| Situation | Example |
| --- | --- |
| Navigation and tab for the same tool | **Version history** |
| Two steps with different effects | **Apply edit** then **Save selected changes** |
| A response was lost during a save | **Save unconfirmed** with the affected object and a supported way to check |
| Several fields need attention | **3 fields need attention** with one linked row per field |

### Cards and modules

Use cards for distinct objects or cohesive work areas. Give each module a
clear label and keep its content, feedback, and controls together. Inside a
module, use aligned rows, lists, or light dividers for related fields. Add an
inner boundary for a distinct child object when it communicates ownership.

For example, State Overview can lead with a commit summary and a content
index above the README. A compact side panel can group repository information
and the Schema binding. Let an index entry open its group in Structure, where
Details explains the selected field. On narrow screens, keep Details reachable
from that field and restore the selection when the reader returns.

In Workspace Shell, group a tool around one user action. Steps on the same
object stay in one card, with one main action that changes as the work moves on. An information card
supports reading or comparison. An action card makes a change or records a
decision. Anchor the object or task at the upper left and the main action,
when present, at the lower right. Keep other elements visually subordinate.
The body layout and visible card edges can vary with the task and style.

For a consequential two-step action, keep the evidence on the card. Replace
the first button with a quiet way back and put the specific confirmation
beside it. Use the accent for an ordinary decision and danger styling for
discard. Repeating the original click or key must never confirm the action.

#### Workspace Shell scrollbars

When content overflows, reveal a thin scrollbar thumb on demand. Keep the
track transparent and the text in place as the thumb appears and disappears.
Wheel, touch and keyboard scrolling must work even when the thumb is hidden.

| Region | When to show the thumb |
| --- | --- |
| Tool card | Show it on hover anywhere in the scrollable body to help readers discover more content. Hide it on pointer exit. Keep it in the right gutter, clear of text and above any fixed actions. |
| Chat history | Show it while the reader scrolls or the pointer is near the right edge for dragging. Fade it once scrolling stops and the pointer is away from the edge. |

Hovering over messages, restoring a conversation and following a streaming
reply should not reveal the chat scrollbar. When readers scroll up, preserve
their place as replies arrive and show **Scroll to latest message** above
the composer until they return to the bottom.

Check short and long content in a narrow split view. Hovering in the middle
of each pane should reveal a thumb only in the overflowing tool card. Verify
that the last row stays clear of fixed actions and that returning to the
latest message resumes automatic following.

#### Card recovery

If one Workspace Shell card fails to render, name the affected tool and
offer a retry in its tab. Warn when the card may lose temporary input.
Reserve page-wide feedback for failures affecting the whole page. To check
isolation, leave text in chat and another card, trigger a render failure
and retry. Both inputs must remain usable. A display retry follows the
[command recovery rules](business.md#b-05-failure-and-recovery-feedback).

### Changes

One change looks the same in chat, a tool panel, Review, History and a pull
request. Use [`ChangeCard`](../src/components/changes/ChangeCard.tsx) for a change
someone acts on, and [`ChangeRow`](../src/components/changes/ChangeRow.tsx) for each
field in it. Between stages, only the stage and its next action change.

- **Show the status in the list.** When rows can be at different stages, put the
  stage on each row. Take its name and icon from
  [`ChangeStatus`](../src/components/changes/ChangeStatus.tsx), so a stage reads
  the same everywhere.
- **Use four objects.** People see a **change**, the **draft**, a **review** and a
  **commit**. Draft and content version numbers are bookkeeping. Keep them in
  details and receipts, out of headings, rows and tabs. Name the current thing
  plainly, and mark an open older one **earlier**.
- **Say a status once.** Leave out a total when every row already shows the same
  status.
- **Link, do not copy.** A row links to the card that owns the next action. See the
  [map of functions](workspace-shell.md#map-of-functions).
- **Show what changed first.** Lead with the headline, then where each change is
  and its value. Put IDs, hashes, exact paths and evidence in the row's details.
- **Use one headline.** [`changeHeadline`](../src/domain/changes/changePresentation.ts)
  writes the title for the proposal, its Review and its commit. A list names the same
  change by the places it touches, such as **Budget and Day 2**, with
  [`changePlaces`](../src/domain/format/valueText.ts). A file name only says where a
  value is stored, so a change inside a file is named by its field: **Flights: 1900 →
  1850**, not **budget.yaml: 1850**.
- **Show the size in color.** [`ChangeTally`](../src/components/changes/ChangeTally.tsx)
  counts what was added, updated and removed, above the values. Its ribbon has one
  short piece for each change and appears when a change mixes kinds. Use it on a
  card or brief, not on every row.
- **Show an answer in color.** In a pull request, a reviewed change is green, one
  that is not used red, a rewritten one graphite, and one that waits amber. The ribbon
  of [`DecisionTally`](../src/components/project/DecisionTally.tsx) and the pressed
  button use the same colors, always with a word and a sign.
- **Read a change on one line.** The name of the field with the part that holds it,
  then the old and the new value, then the decision or the next action. The whole
  row opens. On a phone the values and the decision go under the name. The Overview
  of a pull request is the reference: State, Reviews, History, the preview of a new
  pull request and the Workspace use the same row. Do not write row markup or row
  styles on a page.
- **Use three sizes of one row.** The full row has both values, a decision and a
  story. The compact row, `<ChangeRows columns={false}>`, stands inside another
  row or a chat card. The plain row,
  [`NodeRow`](../src/components/changes/NodeRow.tsx), shows a place and what it
  holds now, without red and green. Schema is built from
  it, and Structure on State has the same columns at the compact size. A plain row that
  changed shows the change in place of its value.
- **Read first, edit on request.** A row is brief. Pressing it only shows more, on
  every page. Editing starts with an **Edit** button in the opened details, never with
  a press on a name or a value. The same button then says **Done**:
  [`EditButton`](../src/components/schemas/EditButton.tsx). A row that a person has
  just added opens ready to edit, because adding is the request. Someone who may not
  edit sees the same details without the button.
- **Give a rule an outline.** A schema holds and a change moves, so they look different.
  A value is a filled box with round corners. A rule is an outline with square corners. A
  rule is an error, with a closed black line, or a warning, with a gray dashed line and a
  warning sign. While people edit, each rule has one switch for it at its top right,
  [`LevelSwitch`](../src/components/schemas/SchemaLevel.tsx). Say **Error** and **Warning** and
  nothing about commits, because a schema only says what has to hold. Rules
  stand on top. What a place means, such as its description, stands below them as plain text
  without a frame, because nothing checks it. Every rule has the same frame,
  [`RuleBox`](../src/components/schemas/RuleBox.tsx): its name, and after a click its values in
  slots and one small example. Never describe a rule there, because the docs do. A row shows
  only the names. In a change, a condition between fields reads as one sentence. A rule that changed has the red and green of every edit inside its
  outline: pass `rule` to the change row. In a story, the outline turns red when the new
  value breaks the rule, with **Does not fit** beside it.
- **Tell the story on demand.** The story opens under its row, in one layout:
  [`ChangeStory`](../src/components/project/ChangeStory.tsx) for two branches,
  [`VersionStory`](../src/components/diff/VersionStory.tsx) for two commits and
  [`DraftStory`](../src/components/changes/DraftStory.tsx) for a draft and for every
  change of a schema. An opened row in All reviews has the same rows and cards as the
  review or the pull request. The rules of a field have the same lines for who set them
  and who approved them. The words that led to it are on a quiet panel at the left,
  and beside them one line for each branch, the earlier value and the Schema rule.
  The first change that waits opens by itself. Do not add a frame or a color to a
  side: the card is the same white and light gray as the rest of the page. Keep a
  story short: the words, one line for the source and one for each side. An outside
  source that nobody checked says **Not verified yet**.
- **Draw every edit one way.** An update starts with **~**: the old value in red, an
  arrow, and the new value in green. Short values share a line and long ones stack.
  An addition is a green line with **+** and a removal a red line with **−**. Mark
  only the words that differ, with a stronger tint, and do not strike text out. The
  signs carry the meaning without color.
- **Keep one left edge.** Text starts 16px inside the card. Values sit 24px further
  in, beside their sign. Use 4, 8, 12, 16 or 24px between elements.
- **Keep one main action.** Place it lower right and name the next step.
- **Account for what is hidden.** Say how many changes or list items are not
  shown. Show null, empty text and missing values as different things.

See every kind and stage at `/dev/ui-components` in development.

### Layout and density

Choose density by region and task. A single page can use both patterns.

| Pattern | Where it helps | How to apply it |
| --- | --- | --- |
| Compact workbench | Scanning, comparing, editing, or reviewing | Align repeated fields, keep row actions in predictable positions, and group related controls. Give long evidence and explanations room to read. |
| Browsing and presentation | Recognizing a project or person, browsing items, or reading an introduction | Give names, identity, previews, and descriptions space according to their role. Use paragraph rhythm and a comfortable reading width. |

For short forms and sparse tools, constrain the content width, align the
content near the top, and let the controls and content set the height. Wide
tables, editors, and side-by-side Diff views can use the space their task
requires. Use local scrolling for wide or bounded content and keep key
controls reachable. State can pair compact Structure controls with a more
spacious README. Schema opens the rules of a field in a
[card at the side](../src/components/schemas/RuleCard.tsx), for reading and for editing. A row
has at most three rule tags and counts the rest. The card starts with the rules. Who set them
and the values come after, closed until someone opens them. It also has a place to try a value. It stays beside the
list, and below 1000px it opens under the row. The Schema page always opens for reading. It starts
with the fields, without a row of totals above them. **Edit** starts editing and brings the
tools with it, and one **Save** makes one commit of the schema and the values, as on State. When a value no longer
fits, the same save asks for a new one in the shared change row.

Check the main content area with zero, few, many, and long items. Distinguish
uncreated content, a filter with no matches, loading, and failure. Provide a
relevant next step when available. Keep normal row spacing with few items.
For many items, choose grouping, pagination, or scrolling based on the task.
Wrap or expand long values and offer a keyboard- and touch-accessible way to
read any truncated information.

### Empty states

Let users scan their options before deciding which details to read. Where
the content would normally appear, pair a short status with the next
action in one row. For several ways to start, give each a labelled row
or card. Keep actions usable with optional explanations and examples
collapsed. Match the surrounding spacing and let the content set the height.

- **Name the gap precisely.** Say only what the
  [current read confirms](architecture.md#a-02-read-refresh-and-invalidation).
  A branch with no commits can still have a private Draft. Offer to
  continue it when available.
- **Offer a step the user can take.** If work can begin in place, show
  the control directly, as in [Workspace chat](workspace-shell.md#live-chat).
  If a prerequisite is missing, guide the user to it. For example, in a
  repository with no commits, Pull requests can direct an editor to
  Workspace to make the first commit. A quiet status is enough when
  there is no available action.
- **Keep a way back to results.** When the whole collection is empty,
  omit search and filter controls that serve no purpose. When only a
  tab or query is empty, keep other tabs reachable and
  [active filters](#preserve-context-and-capabilities) visible and easy
  to clear.

**Verify** with optional details closed. Can users tell what is missing
and act from the visible labels alone? Compare an empty collection, a
filtered result with no matches and a failed read. Check that each action
respects access and carries the intended context.

### Corner radius

Use one scale across the WebUI. The variables live in
[globals.css](../src/app/globals.css). Do not write a pixel radius in a component.

| Component | Variable | Value |
| --- | --- | --- |
| Panel, card, dialog, or table perimeter | `--corner-surface` | 8px |
| Button, input, selector, or control group | `--corner-control` | 6px |
| Small inset mark, such as a key or a highlighted word | `--corner-mark` | 4px |
| Badge, status, or avatar | `--corner-pill` | Full |
| Your own message and the message box in a chat | `--corner-chat` | 18px |
| Shared edge or continuous data row | None | 0 |

Round the exposed corners of a joined surface. Use dividers between rows
and adjoining panes. For example, a tree and its inspector share one rounded
perimeter with square corners along their seam. Check that adjacent surfaces
meet cleanly and that clipping preserves focus indicators.

Special components can define their own geometry when the shape serves a
purpose, such as a pill badge or circular avatar. Discuss other exceptions
in the context of the component and keep the same treatment across its uses.

### Color and tokens

The default WebUI design, **Card desk**, and Workspace Shell share the
[workbench colors](../src/styles/design-variants.css). Keep the page,
repository header and cards neutral in both light and dark modes. Check
that the default design preview in Settings matches the rendered page.
Split browser and Workflow board keep their own surfaces and artwork.
**Graphite is the one T3X color.** It is the logo, the main button, links,
selection and focus, and people cannot change it. Light mode uses `#17191C`
and dark mode uses `#F4F5F7`. Color is kept for meaning: red is removed or
blocked, green is added or done, and amber is changed or waiting for a person.
Everything else is graphite or gray. Repository icons are gray until an owner
picks a color for one.

Build workbench surfaces and typography on a grayscale hierarchy. Use white
and near-white grays in light mode, with dark grays in dark mode. Establish
the page and card boundaries through luminance, spacing, and fine dividers.
Use a colored icon only for a status or a kind of change. Keep routine navigation and control icons neutral. Pair colored
icons, statuses, and Diff marks with readable names, shapes, or structure so
their meaning survives grayscale. Choose a soft fill or a solid accent when
the action or state needs additional emphasis.

| Meaning | Color |
| --- | --- |
| Links, local selection, focus, and every main action, Commit and Push included | Graphite |
| Successful outcome or passed verification | Green with a result label |
| Errors and destructive actions | Red |
| Warnings | Amber |
| Diff | Green added, red removed, amber modified, neutral unchanged |

Use distinct action and result labels even when they share a hue. For
example, **Push** names an action, **Pushed** reports its confirmed result,
and **Verification passed** reports the outcome of a check.

Use the [shared palette](../src/styles/design-variants.css) for pages,
dialogs and portalled controls. Use the default Button for ordinary actions,
including preparation and navigation. Reserve its `commit` variant for
committing a change. Keep result labels, Diff, syntax, branch identities,
avatars and illustrations independent of the action color.

Use `--action` for links and solid fills, `--on-accent` for text on those
fills, `--action-soft` for tinted surfaces and `--ring` for keyboard focus.
Use `--action-hover` and `--action-pressed` on solid controls. Older
`--accent-commit` and `--commit` names are aliases of the same graphite.
Links have the color of the text, so mark a link inside or beside text with
`text-decoration: var(--link-line)`. Keep these roles shared
across page and overlay boundaries. Compare the real components at
`/dev/ui-components` in development, then check the affected page.

These light-theme references describe Card desk.
Give ordinary repository tags one neutral or softly tinted treatment.
A difference in name alone carries no color meaning.

| Role | Light-theme reference |
| --- | --- |
| Page background | `#F8F9FB` |
| Card or reading surface | `#FFFFFF` |
| Secondary surface or table header | `#F6F8FA` |
| Outer border | `#D4DBE4` |
| Inner divider | `#E2E7EE` |
| Primary text | `#17191C` |
| Secondary text | `#576172` |
| Link, focus, or primary action | `#17191C` |
| Soft selection | `--action-soft` |
| Neutral hover | `#EEF3F9` |
| Green | `#06775C` |
| Red | `#B62032` |
| Amber | `#965305` |

Adapt shades and fills to the actual background, content, and interaction
state. For example, darken selected text on a tinted row if needed for
contrast. Preserve the meaning of each color across themes. Choose dark-mode
values against their own surfaces. Check legibility and distinguish hover,
pressed, selected, focus, and disabled states in both modes.

Reuse the closest matching [UI primitives](../src/components/ui/) or
[shared components](../src/components/shared/). Get runtime values from
the semantic tokens in [globals.css](../src/app/globals.css). Prefer shared tokens and
component variants over component-local color, radius, or shadow literals.
Follow the [root typography configuration](../src/app/layout.tsx) and use
monospace for code, YAML, hashes, and logs. Use the existing scale, typically
13px for metadata and 15px for body text. Use the spacing scale and grouping
to adjust density before reducing type size.

### Finishing details

The names below live in `src/app/globals.css`. Choice lists and finger sizes live
in `src/styles/controls.css`. `visualTokenContract.test.ts` refuses a new
exception.

- **Text:** six sizes. 24/600 for a page title and a large number, 18/600 for a
  question or dialog title, 16/600 for a card title, 15/400 for values and
  reading, 14/500 for buttons, tabs and labels, 13/400 for who and when. Three
  weights: 400, 500 and 600. Only the chat welcome, sign-in, Discover and artwork
  are larger. Monospaced letters are for code and commit numbers, not for names.
- **Distance:** 4 between an icon and its word, 8 between buttons in a row, 12
  between rows inside a card, 16 between cards and inside a card, 24 between
  groups.
- **Depth:** a card on the page has a thin line and no shadow. A menu uses
  `--shadow-menu`. A dialog uses `--shadow-dialog` and dims the page. All three
  use `--corner-surface`.
- **Motion:** `--duration-quick` (100 ms) for a menu or a tip, `--duration-open`
  (150 ms) for a row that opens, `--duration-moment` (250 ms) for the T3X block.
  Nothing bounces, no page slides and no number counts up.
- **The T3X moment:** `T3XHome` moves the bright block into its place. Use it only
  after a commit or a merge is confirmed, never for loading or decoration.
- **Loading:** the logo, location, tabs and title stay. For the first half second
  show nothing. After that show gray bars in the size of the rows with
  `PageSkeleton`. A spinner belongs only inside a pressed button.
- **Icons:** one sign for each thing, and the same sign everywhere. The tabs use
  Files, `SchemaMark`, MessageSquare, ClipboardCheck, CirclePlay and Users. Try
  again is RotateCw, a problem is CircleAlert, passed is CircleCheck, Share is
  Share2. Icons are 16px, and 14px only in a small button.
- **Choice lists:** a plain `<select>` already has the shared look. Do not give it
  its own border, arrow or color. Buttons and search fields beside it are 32px
  high too.
- **Errors:** say what did not happen and what is safe, then offer one button:
  "Reviews did not load. Your work is safe." Say that work is safe only for a
  failed read. A failed save says what to do next. When everything fits, show no
  line at all.
- **Fingers and keyboard:** a finger gets 44px. The keyboard mark is
  `2px solid var(--ring)`. Each page has one `h1`, and the project name in the
  header is not one. On a phone the header is one row with the project and the
  menu, then the tabs.
- **Keys:** `/` opens the one search of a project. On a pull request `R`
  marks a change as reviewed, `X` keeps the branch in a conflict and the arrows move. A key acts only on
  the change that has the focus, never while a person types or a dialog is open.
  Listen with `isPlainKey`, draw a key with `Key`, and name it beside the list.

### Interaction and accessibility

- Use the existing control that matches the interaction. Give each icon
  button an accessible name and keep keyboard focus visible. For dialogs,
  move focus inside on open and restore it to a logical control on close.
  Make touch targets easy to reach and activate accurately.
- Keep essential information available without hover, animation, or a
  transient toast. Use motion for feedback or orientation and respect
  reduced-motion preferences.
- Check actual text and background pairs across relevant states and themes.
  Use 4.5:1 for normal text and 3:1 for qualifying large text, with the
  standard's exceptions. Verify that text can reach 200% without losing
  content or functionality.
  [WCAG text contrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html),
  [WCAG text resizing](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)

## Design review

1. Identify the task, primary action, object or version, and evidence the user
   needs. Check [information architecture](#information-architecture) by
   following a task out and back. For example, start on a pinned commit,
   open a group from Overview, select a field in Structure, switch between
   Tree and Code, then visit History. Return after the branch advances.
   Verify the original commit, field, and reading position. Check the
   [interface language](#interface-language) and available actions against
   the governing contracts across entry points.
   When a sample covers the task, explain what you kept or improved and
   check for regressions in access to actions and evidence.
2. Review content extremes, loading, [confirmed empty states](#empty-states),
   failed or stale reads, unconfirmed writes, and recovery where
   relevant. Check that retained data keeps its original identity and that
   recovery does not imply an unsupported server capability. In grayscale,
   check page and card boundaries and object and status recognition. With
   optional disclosure closed, check that the user can still complete the main
   task. Check that layout and alignment survive longer content and larger text.
   Match visual verification to the affected behavior. Use a representative
   desktop viewport by default. Check additional widths only when the change
   affects responsive behavior, addresses a known layout defect, or has explicit
   acceptance requirements. Avoid routine device and viewport sweeps.
3. Check affected interactions such as focus, keyboard navigation, and
   recovery. Follow the
   [repository verification policy](../../../AGENTS.md#verification) for code
   checks and business-flow acceptance.
