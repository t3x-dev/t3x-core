# Exact committed State export

Implements the first YAML/JSON delivery slice of #1503 and #1504 under #1499.

`GET /v1/commits/{digest}/export?project_id=…&format=json|yaml|markdown|html` requires an exact
CommitV2 digest and project read access. Optional `state_digest` is an additional
caller expectation. The server reads the verified project-bound commit graph;
it never resolves HEAD or uses the semantic tree projection to reconstruct the
value. A missing object fails rather than selecting another revision.

The response contains the complete State **value**, serialized as UTF-8 text,
plus the source commit and State descriptors, codec, serialization version,
filename, MIME type, byte length and SHA-256 of the file bytes. Artifact hashes
are ordinary byte hashes, distinct from domain-separated protocol object hashes.

JSON uses ordered keys and two-space indentation. YAML uses the JSON-compatible
schema, ordered keys, quoted strings and no aliases. Both end with a newline.
This is deterministic value serialization, not preservation of source YAML
comments, ordering, anchors or formatting. No model, Leaf, validation run or
renderer is required. Changing the serialization options requires a new
serialization version.

State and historical Commit views share one Export dialog. Before downloading,
the browser checks the returned revision, format, byte length and artifact hash.
It reports “Download started,” which does not imply deployment or validation.
Requests do not mutate commits, create Leaves or append historical delivery rows.

`format=markdown` and `format=html` are files for people to read, titled with the
project's current name. They hold every name, value and relation of the document
and the short version they came from, but they cannot be read back as a State, and
asking for the full State value in them is refused. The HTML page is one plain
file: no script, no outside request, every name and value escaped. State's Share
dialog shows the page in a frame with an empty sandbox, so it never runs with the
app's session. The page stays deliberately simple.

A person who can edit the project may create a public link to one version from
the Share dialog. `GET /v1/share/{token}` then returns that page and the commit
digest only: no author, message, decision or history. The link keeps pointing at
the same version, and stops when it is turned off or the project is deleted.

Schema renderers are not used in any export. No renderer format is advertised
until #1316 provides a qualified renderer export capability.
Presentation resources are not fetched or appended. If a business State itself
contains a field named `readme`, that field remains part of its full value; field
names are not guessed to be presentation resources. Exports are not full project
backups (#1418), semantic subset exports, deployment adapters or validation
certificates. Schema binding and validation resolution remain separate concerns
and are not inferred from tags or the export format.

For a fixed delivery unit that also carries the verified committed Schema, use
the separate [portable artifact](portable-artifact.md) contract.
