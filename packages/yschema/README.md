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

## Strict and flexible

`strict: true` rejects anything the schema does not declare. Without it, the same
content is accepted and listed in `result.warnings`, which never affects `valid`
or `ready`.
