# Since you were last here

State opens with what changed on a branch since the person last looked at it.

- `last_seen_versions` keeps one commit for each person, project and branch.
- `GET /v1/projects/{projectId}/since` returns that commit, the commits after it and any moves.
  `PUT` records a new one. Only a person has a last seen version, so an agent cannot move it.
- The web compares the two versions directly. A value that changed several times shows once, from
  the value last seen to the value today.
- A first visit, or a visit after only the person's own changes, records the version and shows
  nothing. Otherwise the list stays until the person chooses **Got it**.
- Rows name who changed them for up to 19 commits. After a longer absence they show without names.
