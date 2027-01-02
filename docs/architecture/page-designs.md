# Page designs

Every project has a default page before anyone designs one. T3X makes it from the values alone, without
AI. A project can hold any topic, so there is one plain look: a title, headings, and names with their
values, written exactly as they are. A `title` or `name` becomes the headline. The only T3X part is the
small logo beside the version.

A page design is HTML with empty places. T3X fills them from a committed version, without AI, so the
page always shows committed values.

| Write | To get |
|---|---|
| `{{trip/people}}` | One value. `~1` stands for `/` and `~0` for `~` inside a name |
| `{{trip/day_2 \| name}}` | The name of the field, Day 2. `{{. \| name}}` is the name of the item inside `data-each` |
| `data-each="trip/stays"` | The element once for each item of a list, or for each entry of a group. In a group that holds both plain values and groups, the groups are the items. Inside: `{{.}}`, `{{./name}}` and `{{#}}` for its number |
| `data-if="trip/notes"` | The element only while the field has a value |
| `{{trip/cost \| number}}` | 195000 written as 195,000 |
| `data-sort="date"` | Next to `data-each`: the items in the order of one of their fields |
| `data-bar="budget/build of budget/total"` | The element as wide as that share, for charts that follow the values |
| `{{@project}}` | The name of the project |

- **Rebuilt, never copied.** T3X reads the design into a tree and writes it again from a list of
  allowed elements and attributes. Scripts, links, pictures, forms, frames and outside files are
  refused. The page also forbids all requests and runs in a sandbox without scripts,
  where only a link may open a new tab.
- **No typed values.** Numbers written into the design are refused, in the page and in its styles.
  So is a longer value copied from the version. Other words are the author's, and the person who
  approves the design reads them.
- **Nothing left out quietly.** The person sees which fields the design does not show.
- **Each value shows its origin.** Point at a value, or tap it, to see the field, the day of the
  commit that last changed it and that a person committed it. People in the project also see who, the
  saved words behind it and a link to the change. The public link and the downloaded file never carry
  those. For them a second link opens the YAML at the line of that value. The notes are T3X's own styles, without scripts, and a design cannot restyle them.
- **Read back before anyone sees it.** This is plain code, no AI. T3X parses the finished page again and
  compares every value that carries a note with the YAML file of the version, read back from its text.
  It also follows every link behind a value, to the commit or to the line of the file, and expects the
  same value there. A link that leads elsewhere is left out and counted in Share. Share and Run say how many match. If one differs, nobody
  gets that page: public links show the default page, and Share lists the values. The check covers
  values only. Words the author typed are for the person who approves the design to read, and the
  widths of bars are not compared.
- **A person decides.** `page_designs` keeps at most one design in use and one that waits for each
  project. An app can propose, but only a person can approve or remove one. Approval names the exact
  design, so a newer proposal is never approved by accident.
- **From a chat.** Claude or ChatGPT sends a design with `t3x_propose_page_design` and gives the
  person a link that opens Share.
- **From T3X itself.** In Share, **Design** lets the AI of this T3X write a design, with the same rules
  and checks. It uses the configured AI key, and the person can choose the model.
  **Design prompt** in Share says how the page should look. It starts with T3X's own words, a person can
  change them, and the request for their own Claude or Codex carries the same words. The rules above
  always apply. It sees what the values look like, with long texts and
  lists cut. A broken rule or a field that is left out gets one more try, and all of it stops after two minutes. A hosted T3X can
  limit it to a plan through the `project.page-design` feature.
- **Every version.** The approved design is used for each version and behind public links. If a
  version does not fit it, the link shows the default page.
