# T3X for developers

This page covers the engines, current coverage, local setup and package versions.
For what T3X is and why it exists, start with the [README](../README.md).

T3X asks for a **change** instead of a new file. A person or an agent describes
what should be different. T3X turns that into exact operations, applies them the
same way every time, checks the result against a schema, and waits for a decision
before anything enters history.

```text
"Upgrade nginx"  ->  exact operations  ->  schema check  ->  your decision  ->  commit
```

## Try it in one minute

This example uses only the published engines. It needs no server, account or AI
key.

```bash
npm install @t3x-dev/yops @t3x-dev/yschema
```

Save as `change.mjs` and run `node change.mjs`:

```js
import { applyYOps, parseYOpsYaml } from '@t3x-dev/yops';
import { validateTree } from '@t3x-dev/yschema';

const compose = {
  services: { web: { image: 'nginx:1.28-alpine', restart: 'unless-stopped' } },
};

const schema = {
  yschema: '0.1',
  name: 'compose-services',
  strict: true, // reject anything the schema does not declare
  nodes: {
    services: {
      required: true,
      repeated: true,
      requiredSlots: ['image'],
      slots: {
        image: { type: 'string' },
        restart: { enum: ['no', 'always', 'on-failure', 'unless-stopped'] },
      },
    },
  },
};

function propose(yaml) {
  const { ops } = parseYOpsYaml(yaml);
  const result = applyYOps(compose, ops);
  if (!result.ok) return console.log('not applied:', result.error.code);
  const check = validateTree({ schema, tree: result.doc });
  console.log(check.ready ? 'ready:' : 'rejected:', check.errors[0]?.message ?? result.doc.services.web);
}

// Change the image, but only if it is still the version we reviewed.
propose(`
- assert: { path: services/web/image, equals: "nginx:1.28-alpine" }
- set: { path: services/web/image, value: "nginx:1.29-alpine" }
`);

// A plausible mistake: the Compose field is "restart".
propose(`
- set: { path: services/web/restarts, value: always }
`);

// Written against a version that is no longer there.
propose(`
- assert: { path: services/web/image, equals: "nginx:1.27-alpine" }
- set: { path: services/web/image, value: "nginx:1.29-alpine" }
`);
```

```text
ready: { image: 'nginx:1.29-alpine', restart: 'unless-stopped' }
rejected: services/web/restarts is not declared in schema.
not applied: ASSERTION_FAILED
```

## How it works

- **Changes, not rewrites.** [YOps](../packages/yops/) has 18 operations with fixed
  behavior. The same base and operations always give the same result, and a failed
  step stops the whole change.
- **A strict gate.** [YSchema](../packages/yschema/) reports unknown fields, wrong
  types, disallowed values and missing required fields before commit.
- **The reason stays attached.** A commit keeps its source, rationale, checks and
  decision. You can trace one field back through its history.
- **A decision before history.** Compare, branch, merge and revert structured
  state. Failed checks and overrides stay visible.
- **One path for people and agents.** The WebUI, API, CLI and MCP server all
  propose changes the same way.

## What T3X can check today

Strict means strict within the schema you give it. This is the current coverage:

| Target | Status | Coverage |
|:--|:--|:--|
| Your own YAML or JSON | Works | Fields, types, allowed values, patterns, required parts |
| Agent Skills | Works | Schema and export to a `SKILL.md` bundle |
| Docker Compose | Partial | Starter schema for image, ports, environment and restart |
| Kubernetes manifests | Not yet | Containers and ports are lists, which YSchema cannot check inside |

YSchema does not validate items inside lists. A malformed port entry or
container can pass, so run `docker compose config` or
[kubeconform](https://github.com/yannh/kubeconform) before you deploy.

**Next:** checks inside lists, then the full Compose specification and Kubernetes
manifests checked against their official schemas.

## Where T3X fits

T3X works alongside these tools. It covers the step between "someone wants a
change" and "the file is deployed".

| You already use | It is good at | T3X adds |
|:--|:--|:--|
| Git and pull requests | Versioning any text file | Changes by field instead of by line, with schema checks and the reason attached |
| AI structured output | Returning JSON in the right shape | Edits to a document that already exists, replayed without the AI |
| [kubeconform](https://github.com/yannh/kubeconform), [Conftest](https://github.com/open-policy-agent/conftest) | Checking finished files | A record of who proposed the change, why, and who accepted it |
| [CUE](https://github.com/cue-lang/cue), [KCL](https://github.com/kcl-lang/kcl) | Writing config in a typed language | Plain YAML and JSON, with no new language for the file's owner |
| [Dolt](https://github.com/dolthub/dolt) | Git-style versioning for SQL tables | The same idea for nested documents |

If you want to generate configuration from scratch or deploy it to a cluster, use
the tools built for that. Use T3X when an existing configuration keeps changing
and you need to know that each change was exact, checked and agreed.

## Run the full application

The WebUI adds chat, private drafts, review and history. Chat needs an AI
provider key. Editing, review and history do not.

```bash
git clone https://github.com/t3x-dev/t3x-core.git
cd t3x-core
pnpm install
pnpm dev:api     # http://localhost:8000
pnpm dev:webui   # http://localhost:3000, in a second terminal
```

Requires Node.js 20+ and pnpm 10+. To run it with Docker instead:

```bash
cp .env.example .env
docker compose up -d --build
```

Read the [deployment guide](deployment.md) before exposing T3X beyond
localhost.

## Versions

T3X is in public alpha. Its published npm surface is intentionally narrow. This
page describes [**T3X v1.15.0**](https://github.com/t3x-dev/t3x-core/releases/tag/t3x-v1.15.0)
and these packages:

| Package | Status | Version | Use |
|:--|:--|:--|:--|
| [`@t3x-dev/yops`](../packages/yops/) | public alpha | 1.2.1 | Apply exact changes |
| [`@t3x-dev/yschema`](../packages/yschema/) | public alpha | 1.3.1 | Check the result |
| [`@t3x-dev/transition`](../packages/transition/) | public alpha | 0.1.0 | Verify change records |
| [`@t3x-dev/local`](../apps/local/) | public alpha, release-train paused | 1.0.0 | Older local installer |

- **Only the versions above are current.** Earlier releases are discontinued and
  receive no fixes. Their documentation stays available at their release tag.
- **Breaking changes can happen in any alpha release.** They are listed in the
  [release notes](https://github.com/t3x-dev/t3x-core/releases). Pin exact versions.
- **`@t3x-dev/local` is behind this release.** `npx -p @t3x-dev/local t3x-local`
  installs an August 2026 build and supports Apple silicon Macs only. Run from
  source for the current application.
- The WebUI, API, CLI, MCP server, runner and storage packages remain internal
  or preview surfaces and may change.

CI fails when this section does not match the release.
