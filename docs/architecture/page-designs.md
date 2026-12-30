# Page designs

Every project has a default page before anyone designs one. T3X makes it from the values alone, without
AI. The shape of the values decides the look: short facts stand side by side, alike entries become
cards, entries with an order become steps, and long text reads as text. A `title` or `name` becomes the
headline. Every value of the version is on the page, and true and false read as Yes and No.

A page design is HTML with empty places. T3X fills them from a committed version, without AI, so the
page always shows approved values.

| Write | To get |
|---|---|
| `{{trip/people}}` | One value. `~1` stands for `/` and `~0` for `~` inside a name |
| `data-each="trip/stays"` | The element once for each item of a list, or of a group of named entries. Inside: `{{.}}`, `{{./name}}` and `{{#}}` for its number |
| `data-if="trip/notes"` | The element only while the field has a value |
| `{{trip/cost \| number}}` | 195000 written as 195,000 |
| `data-sort="date"` | Next to `data-each`: the items in the order of one of their fields |
| `data-bar="budget/build of budget/total"` | The element as wide as that share, for charts that follow the values |
| `{{@project}}` | The name of the project |

- **Rebuilt, never copied.** T3X reads the design into a tree and writes it again from a list of
  allowed elements and attributes. Scripts, links, pictures, forms, frames and outside files are
  refused. The page also forbids all requests and runs in an empty sandbox.
- **No typed values.** Numbers written into the design are refused, in the page and in its styles.
  So is a longer value copied from the version. Other words are the author's, and the person who
  approves the design reads them.
- **Nothing left out quietly.** The person sees which fields the design does not show.
- **Each value shows its origin.** Point at a value, or tap it, to see the field, the day of the
  commit that last changed it and that a person approved it. People in the project also see who, the
  saved words behind it and a link to the change. The public link and the downloaded file never carry
  those. For them a second link opens the YAML at the line of that value. The notes are T3X's own styles, without scripts, and a design cannot restyle them.
- **Read back before anyone sees it.** T3X parses the finished page again and compares every value
  that carries a note with the version. Share and Run say how many match. If one differs, nobody
  gets that page: public links show the default page, and Share lists the values. The check covers
  values only. Words the author typed are for the person who approves the design to read, and the
  widths of bars are not compared.
- **A person decides.** `page_designs` keeps at most one design in use and one that waits for each
  project. An app can propose, but only a person can approve or remove one. Approval names the exact
  design, so a newer proposal is never approved by accident.
- **From a chat.** Claude or ChatGPT sends a design with `t3x_propose_page_design` and gives the
  person a link that opens Share.
- **Every version.** The approved design is used for each version and behind public links. If a
  version does not fit it, the link shows the default page.
