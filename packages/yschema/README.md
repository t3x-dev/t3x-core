# @t3x-dev/yschema

Schema validation helpers for T3X structured state. YSchema is the alpha
validation candidate that checks schema-backed YAML data and can report
deterministic fixes as YOps-compatible operations.

## What

`@t3x-dev/yschema` validates structured YAML values against a small schema
contract used by T3X. It is designed to sit next to YOps: YSchema checks state,
and YOps remains the deterministic mutation path.

## Why

T3X needs schema-backed state to be reviewable before it becomes a commit.
YSchema gives callers a package-level validation surface for catching shape
issues and preparing deterministic repair operations without requiring an LLM
in the mutation path.

## Release status

`@t3x-dev/yschema@1.3.1` is part of the public T3X alpha release surface.
Package visibility is public on npm, and the version is aligned with the T3X
alpha release train.

## Install

```bash
npm install @t3x-dev/yschema
```

## Sample

```typescript
import { validateTree } from '@t3x-dev/yschema';

const result = validateTree({
  schema: {
    yschema: '0.1',
    name: 'release-plan',
    nodes: {
      plan: {
        required: true,
        requiredSlots: ['title'],
        slots: {
          title: { type: 'string' },
        },
      },
    },
  },
  tree: {
    plan: {
      title: 'Release plan',
    },
  },
});

if (!result.valid) {
  console.log(result.errors);
}
```

## Lists and objects

A field of type `array` or `object` is unchecked inside until the schema
describes its contents:

```yaml
yschema: "0.1"
name: kubernetes-pod
strict: true
nodes:
  spec:
    slots:
      containers:
        type: array
        itemKey: name # required and unique in the list
        items:
          type: object
          requiredProperties: [name, image]
          properties:
            name: { type: string }
            image: { type: string }
            imagePullPolicy: { enum: [Always, IfNotPresent, Never] }
```

An error names the exact item, such as `spec/containers/1/image`. Property names
may use any case. `default`, `provenanceRequired` and `yopsHint` apply to a whole
field, not to a value inside it.

## Strict, guided and free

A mode decides what happens when content does not match the schema.

| | Undeclared field | Wrong value | Missing required field |
| --- | --- | --- | --- |
| `strict` | Blocks | Blocks | Blocks |
| `guided` (default) | Warning | Blocks | Blocks |
| `free` | Allowed | Warning | Warning |

Set `mode` on the schema, and on any node that should differ. A node's mode
covers everything inside it:

```yaml
yschema: "0.1"
name: service
mode: strict
nodes:
  service:
    slots:
      image: { type: string }
  notes:
    mode: free
```

`strict: true` still means `mode: strict`. Warnings are listed in
`result.warnings` and never affect `valid` or `ready`. A mode does not decide who
approves a change.

## Single values

A node can be one value instead of a group of slots. This checks fields at the
top of a file:

```yaml
nodes:
  apiVersion: { required: true, value: { const: apps/v1 } }
  kind: { required: true, value: { const: Deployment } }
```

## Names

Node and slot names start with a letter and may use letters, numbers, `_` and
`-`, so `apiVersion` works as written. Items of a repeated node may also use dots
and start with a number, such as `my-app`, `api.v2` or `2048-game`. Case matters.
Relation types use lowercase letters, numbers and `_`.

Other names, such as the label `app.kubernetes.io/name`, can appear inside an
`object` slot or a `free` node.
