# Product Leaf retirement

The Leaf output feature has been retired. The former Leaf read and write routes
return `404 NOT_FOUND` after authentication. Dedicated CLI commands, Web
views, and MCP tools and resources have been removed. Existing Leaf share links
no longer resolve. Use the State or Commit export action for versioned delivery.
Full-State export preserves the stored representation and has a distinct project
archive contract.

Historical database rows remain available to project archive and verification
tools. A YAML tree leaf and the public Transition leaf package are separate
concepts.

`node tools/leaf-retirement-audit.mjs` inventories remaining route compatibility
without contacting a database. Operators may request a scoped read-only scan:

```sh
node tools/leaf-retirement-audit.mjs --project PROJECT_ID --database-url-env T3X_AUDIT_DATABASE_URL
```

The scan uses a read-only transaction and reports aggregate counts. It does not
authorize deletion or establish a complete archive. See the [archive verification
contract](project-archive-verification.md) for the archive boundary.
