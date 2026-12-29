# Page designs

A page design is HTML with empty places. T3X fills them from a committed version, without AI, so the
page always shows approved values.

| Write | To get |
|---|---|
| `{{trip/people}}` | One value. `~1` stands for `/` and `~0` for `~` inside a name |
| `data-each="trip/stays"` | The element once for each item. Inside: `{{.}}`, `{{./name}}` and `{{#}}` for its number |
| `data-if="trip/notes"` | The element only while the field has a value |
| `{{@project}}` | The name of the project |

- **Rebuilt, never copied.** T3X reads the design into a tree and writes it again from a list of
  allowed elements and attributes. Scripts, links, pictures, forms, frames and outside files are
  refused. The page also forbids all requests and runs in an empty sandbox.
- **No typed values.** Numbers written into the design are refused, in the page and in its styles.
  So is a longer value copied from the version. Other words are the author's, and the person who
  approves the design reads them.
- **Nothing left out quietly.** The person sees which fields the design does not show.
- **A person decides.** `page_designs` keeps at most one design in use and one that waits for each
  project. An app can propose, but only a person can approve or remove one. Approval names the exact
  design, so a newer proposal is never approved by accident.
- **Every version.** The approved design is used for each version and behind public links. If a
  version does not fit it, the link shows the simple page.
