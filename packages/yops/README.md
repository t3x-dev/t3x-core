# @t3x-dev/yops

## What

Five words that say every change to a YAML or JSON document: `set`, `add`,
`remove`, `rename` and `move`. The same document and the same steps always give
the same result.

```yaml
- { set: /trip/budget, to: 4500, was: 4000 }
- { add: { price: 90 }, in: /trip, name: hotel }
- { remove: /trip/notes }
- { rename: /trip/hotel, to: stay }
- { move: '/trip/days/[date=2027-04-11]', before: '/trip/days/[date=2027-04-10]' }
```

## Why

Each word changes one fact about a thing, and the thing stays the same thing. T3X
writes every change this way, so people, AI and tools can propose changes while
fixed code does them.

## Release status

`@t3x-dev/yops@1.2.1` is part of the public T3X alpha release surface.
Package visibility is public on npm.

## Install

```bash
npm install @t3x-dev/yops
```

## Sample

```typescript
import { applySteps, stepsBetween } from '@t3x-dev/yops';

const trip = { trip: { budget: 4000, notes: 'draft' } };

const result = applySteps(trip, [
  { set: '/trip/budget', to: 4500, was: 4000 },
  { add: { price: 90 }, in: '/trip', name: 'hotel' },
  { remove: '/trip/notes' },
]);

// result.ok === true
// result.document: { trip: { budget: 4500, hotel: { price: 90 } } }

stepsBetween(trip, { trip: { budget: 4500, notes: 'draft' } });
// [{ set: '/trip/budget', to: 4500, was: 4000 }]
```

- `applySteps(document, steps)` does all steps in order, or none of them. The
  document that you give it is never changed.
- `stepsBetween(before, after)` writes the difference between two documents. It
  never writes `rename`, because two documents cannot show what a person meant.
- `parseYOpsYaml(yaml)` reads steps from YAML.

## The words

| Word | What it does | Example |
|------|--------------|---------|
| `set` | Gives a place a new value. With `was`, only when that is still the value. | `{ set: /trip/budget, to: 4500 }` |
| `add` | Adds a field to a section, or an item to a list. | `{ add: spring, in: /trip/tags }` |
| `remove` | Takes a field or an item out. | `{ remove: /trip/notes }` |
| `rename` | Gives a field or an item a new name. Everything inside stays. | `{ rename: /trip/hotel, to: stay }` |
| `move` | Puts a field or an item somewhere else, or at another position. | `{ move: /trip/hotel, in: /plan }` |

## Places

A place is a JSON Pointer. Inside a list, an item has its number from 0, or its
name in brackets.

```text
/trip/budget                          a field
/trip/days/0                          the first item of a list
/trip/days/[date=2027-04-10]/city     a field of the item with this date
/trip/tags/[=spring]                  the item that is this text
```

`~1` is a `/` in a name, and `~0` is a `~`.

## Errors

| Code | Meaning |
|------|---------|
| `NOT_FOUND` | There is nothing at this place |
| `ALREADY_EXISTS` | The name is taken |
| `NOT_UNIQUE` | Two items share this name |
| `WAS_DIFFERENT` | The value is not the one in `was` |
| `WRONG_KIND` | The place holds another kind of thing than the word needs |
| `INSIDE_ITSELF` | A thing cannot move into itself |
| `INVALID_STEP`, `INVALID_PLACE`, `INVALID_VALUE` | The step cannot be read |

## Version 1

Version 1 is the 18 operations in `yops.yaml`, such as `define`, `populate` and
`append`. T3X reads commits that were written with them and writes no new ones.

- `applyYOps(document, operations)` does them.
- `stepsFromOperations(document, operations)` writes them as the five words, with
  the same result.

## Stability policy

`yops-v2.yaml` is the contract of the five words. A word is not added, removed or
given another meaning without a new version.

`yops.yaml` is the contract of version 1. Each operation and field has a status:

| Status | Meaning |
|--------|---------|
| `frozen` | Removing it, or changing its type or meaning, is breaking and needs a breaking-change declaration. |
| `evolving` | It can gain compatible additions. Anything else needs a breaking-change declaration. |
| `experimental` | It is not a stable contract yet. |

A field that is going away stays in the contract for a while. It declares
`deprecated_in`, the version in which that began, and can name a
`replacement_field`. Using it returns a `DEPRECATED_FIELD` warning, and the result
stays the same.

See the [stability policy](../../docs/release/stability-policy.md) of T3X.

## License

[Apache License 2.0](../../LICENSE)
