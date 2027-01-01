# Issues

An issue is a question or a problem about one value, one section or the whole project. It never
changes content.

- **One count.** Issues and pull requests of a project share one count (`nextProjectNumber`), held
  by a lock until the new row is stored. A number names one thing and is never used again.
- **A place that lasts.** An issue stores the path of its entry together with the commit in which it
  had that path, so it follows recorded moves. It also keeps the value of that moment, but not the
  content of a section. An item of a list only has a position, so an issue about it is about the
  list.
- **Closing.** A pull request into `main` that says `Fixes #5` (also `closes` or `resolves`) in its
  title, description or linked work closes that issue in the transaction of its merge. A person can
  also close it with a reason, and reopen it.
- **Who.** Everyone with access to the project reads and writes issues, as on GitHub. People who can
  edit decide on every issue. Anyone else closes only their own, and reopens it only when they
  closed it themselves. Apps cannot write yet.
- **Visitors.** The owner of a public project that shares its values chooses `public_issues`. With
  `everyone`, all people read the issues and a signed-in person writes them with the rights above.
  With `members`, visitors only read. With `off`, they see nothing, which is also what a project
  from before this choice keeps, so nothing that was written for the team becomes public by itself.
  Visitors have their own routes (`/v1/public/explore/…/issues` and `/v1/explore/…/issues`). These
  name people instead of accounts and leave out every other branch.
- **Branches and pull requests.** The owner also chooses how much visitors read, with
  `public_reading`. `values` shares `main`. `all` shares every branch and the pull requests with
  their comments. A new public project starts with `all`, as on GitHub. A project that was public
  before keeps what it had until its owner agrees to more. Drafts and sources are never public.
  Visitors have their own routes here too. They comment where `public_issues` is `everyone`, and
  cannot resolve, close or merge.
- **Words of strangers.** A comment by a visitor carries `from_visitor`. It is left out of the
  comments that Workspace AI and connected apps work from, because anyone can write one. People
  read it on the page of the pull request.

Issues stay in the T3X where they were written. A project file does not carry them, as it does not
carry pull requests.
