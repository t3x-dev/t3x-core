import type { YValue } from '../types';
import { runSteps, type Step, type StepError } from './apply';
import {
  copyTracked,
  type ItemKeys,
  isList,
  isSection,
  isSingle,
  itemName,
  itemNames,
  type Node,
  type Tracked,
  toValue,
  track,
} from './node';
import { fieldStep, itemStep, type Place } from './place';
import { copyValue, type Scalar, sameValue } from './value';

export type Side = 'ours' | 'theirs';

export interface MergeInput extends ItemKeys {
  /** The document both sides started from. */
  document: YValue;
  ours: readonly Step[];
  theirs: readonly Step[];
  /**
   * Steps that come before `theirs` and are not wanted. With them, one commit of a branch is
   * picked. Without them, a whole branch is merged.
   */
  before?: readonly Step[];
  /** The side a person chose, by the id of the question. */
  answers?: Readonly<Record<string, Side>>;
}

/** The two sides want different things. Only a person can say which one is right. */
export interface Question {
  id: string;
  fact: 'existence' | 'value' | 'name' | 'section' | 'order';
  /** Where the thing was at the start. A new thing has the place it got. */
  place: Place;
  /** The value, name, section or order of each side. Missing when the thing is not there. */
  base?: YValue;
  ours?: YValue;
  theirs?: YValue;
}

export type MergeResult =
  | { ok: true; document: YValue }
  | { ok: false; questions: Question[] }
  | { ok: false; error: StepError & { side: Side | 'before' | 'document' } };

/** Where a thing is in one version. */
interface Spot {
  node: Node;
  parent?: string;
  name?: string;
}
type Version = Map<string, Spot>;

/** A thing in the result. A missing parent is the document itself. */
interface Merged {
  parent?: string;
  name?: string;
  /** The version that says if this is a section, a list or a single value, and which value. */
  from: Spot;
  /** Everything about this thing and what is in it comes from this side. */
  whole?: Side;
}

/** Puts two changes of one document together. It never picks a side by itself. */
export function mergeSteps(input: MergeInput): MergeResult {
  const start = copyValue(input.document);
  if ('problem' in start)
    return {
      ok: false,
      error: {
        code: 'INVALID_VALUE',
        side: 'document',
        message: `The document: ${start.problem}.`,
      },
    };
  const document = track(start.value, input, 'start ');
  const before = copyTracked(document, 'theirs ');
  const ours = copyTracked(document, 'ours ');
  let error = runSteps(before, input.before ?? []);
  if (error) return { ok: false, error: { ...error, side: 'before' } };
  const theirs = copyTracked(before, 'picked ');
  error = runSteps(ours, input.ours);
  if (error) return { ok: false, error: { ...error, side: 'ours' } };
  error = runSteps(theirs, input.theirs);
  if (error) return { ok: false, error: { ...error, side: 'theirs' } };
  return new Merge(before, ours, theirs, input.answers ?? {}).result();
}

function versionOf({ root }: Tracked): Version {
  const version: Version = new Map();
  const visit = (node: Node, parent?: string, name?: string) => {
    version.set(node.id, { node, parent, name });
    for (const [key, child] of childrenOf(node))
      visit(child, node.id, typeof key === 'string' ? key : undefined);
  };
  visit(root);
  return version;
}

const childrenOf = (node: Node): [string | number, Node][] =>
  isSection(node) ? [...node.content] : isList(node) ? [...node.content.entries()] : [];
const idsIn = (node: Node | undefined) =>
  node ? childrenOf(node).map(([, child]) => child.id) : [];
const sameList = (left: readonly unknown[], right: readonly unknown[]) =>
  left.length === right.length && left.every((item, index) => item === right[index]);
const kindOf = (node: Node) => (isSection(node) ? 'section' : isList(node) ? 'list' : 'single');

/** Two new things with one name in one place are the same thing. They get the same id. */
function alignNew(base: Tracked, ours: Tracked, theirs: Tracked) {
  const old = versionOf(base);
  const other = versionOf(theirs);
  const visit = (left: Node, right: Node) => {
    if (isSection(left) && isSection(right)) {
      for (const [name, child] of left.content) pair(child, right.content.get(name));
    } else if (isList(left) && isList(right)) {
      const names = itemNames(left);
      const others = itemNames(right);
      const items: Node[] = left.content;
      for (const [index, child] of items.entries())
        pair(child, names && others ? right.content[others.indexOf(names[index]!)] : undefined);
    }
  };
  const pair = (left: Node, right: Node | undefined) => {
    if (right && !old.has(left.id) && !old.has(right.id)) left.id = right.id;
    const same = other.get(left.id);
    if (same) visit(left, same.node);
  };
  visit(ours.root, theirs.root);
}

class Merge {
  private readonly base: Version;
  private readonly ours: Version;
  private readonly theirs: Version;
  private readonly things = new Map<string, Merged>();
  private readonly questions = new Map<string, Question>();

  constructor(
    base: Tracked,
    ours: Tracked,
    theirs: Tracked,
    private readonly answers: Readonly<Record<string, Side>>
  ) {
    alignNew(base, ours, theirs);
    this.base = versionOf(base);
    this.ours = versionOf(ours);
    this.theirs = versionOf(theirs);
  }

  result(): MergeResult {
    this.decideWhole();
    this.decideExistence();
    this.decideFacts();
    // Each answer can uncover the next question, so this goes on until nothing changes.
    for (let round = 0; round <= this.things.size * 3; round++)
      if (!this.untieCircles() && !this.leaveRemoved() && !this.separateNames()) break;
    const root = [...this.things].find(([, thing]) => thing.parent === undefined)![0];
    const value = this.build(root);
    if (this.questions.size) return { ok: false, questions: [...this.questions.values()] };
    const copy = copyValue(value);
    return 'problem' in copy
      ? {
          ok: false,
          error: { code: 'INVALID_VALUE', side: 'theirs', message: `The result: ${copy.problem}.` },
        }
      : { ok: true, document: copy.value };
  }

  private side(side: Side) {
    return side === 'ours' ? this.ours : this.theirs;
  }

  /** The chosen side, or nothing after the question is written down. */
  private ask(
    fact: Question['fact'],
    id: string,
    show: (spot: Spot, version: Version) => YValue
  ): Side | undefined {
    const place = this.placeOf(id);
    const key = `${fact} ${place}`;
    const answer = Object.hasOwn(this.answers, key) ? this.answers[key] : undefined;
    if (answer === 'ours' || answer === 'theirs') return answer;
    const question: Question = { id: key, fact, place };
    for (const side of ['base', 'ours', 'theirs'] as const) {
      const spot = this[side].get(id);
      if (spot) question[side] = show(spot, this[side]);
    }
    if (!this.questions.has(key)) this.questions.set(key, question);
    return undefined;
  }

  private placeOf(id: string): Place {
    const version = [this.base, this.ours, this.theirs].find((one) => one.has(id))!;
    return placeIn(version, id);
  }

  /** True when a side changed the thing or anything in it. */
  private touched(version: Version, id: string, inside = false): boolean {
    const now = version.get(id);
    const old = this.base.get(id);
    if (!now || !old) return now !== old;
    if (!inside && (now.parent !== old.parent || now.name !== old.name)) return true;
    if (kindOf(now.node) !== kindOf(old.node)) return true;
    if (isSingle(now.node)) return now.node.content !== old.node.content;
    const ids = idsIn(now.node);
    const oldIds = idsIn(old.node);
    if (isList(now.node) ? !sameList(ids, oldIds) : ids.length !== oldIds.length) return true;
    return ids.some((child) => this.touched(version, child));
  }

  /** Without names it is only certain what is what when items were edited, or only added. */
  private certain(version: Version, id: string) {
    const old = idsIn(this.base.get(id)?.node);
    const now = idsIn(version.get(id)!.node);
    if (sameList(now, old)) return true;
    const kept = now.filter((child) => old.includes(child));
    return sameList(kept, old) && kept.every((child) => !this.touched(version, child));
  }

  /** Things where the sides cannot be put together part by part. One side is taken whole. */
  private decideWhole() {
    for (const [id, ours] of this.ours) {
      const theirs = this.theirs.get(id);
      if (!theirs || this.things.has(id)) continue;
      const base = this.base.get(id);
      const changed = (['ours', 'theirs'] as const).filter((side) =>
        base ? this.touched(this.side(side), id, true) : true
      );
      if (!changed.length) continue;
      if (changed.length === 2 && sameValue(toValue(ours.node), toValue(theirs.node))) {
        this.takeWhole(id, 'ours');
        continue;
      }
      const mixed = kindOf(ours.node) !== kindOf(theirs.node);
      const nodes = [base?.node, ours.node, theirs.node].filter((node) => node !== undefined);
      const unnamed = nodes.some((node) => isList(node) && !itemNames(node));
      const unclear =
        mixed ||
        (isList(ours.node) &&
          unnamed &&
          !(base && isList(base.node) && itemNames(base.node)) &&
          !(['ours', 'theirs'] as const).every((side) => this.certain(this.side(side), id)));
      if (!unclear) continue;
      const side =
        changed.length === 1 ? changed[0]! : this.ask('value', id, ({ node }) => toValue(node));
      this.takeWhole(id, side ?? 'ours');
    }
  }

  private takeWhole(id: string, side: Side) {
    const version = this.side(side);
    const visit = (child: string) => {
      const from = version.get(child)!;
      this.things.set(child, { parent: from.parent, name: from.name, from, whole: side });
      idsIn(from.node).forEach(visit);
    };
    const { parent, name } = version.get(id)!;
    visit(id);
    // Where the thing itself is, and its name, are still decided one by one.
    this.things.set(id, { parent, name, from: version.get(id)!, whole: side });
    const drop = (child: string) => {
      if (!version.has(child)) this.dropped.add(child);
      idsIn(this.side(other(side)).get(child)?.node).forEach(drop);
    };
    drop(id);
  }

  private readonly dropped = new Set<string>();

  private decideExistence() {
    const decided = new Map<string, { missing: Side; keep: boolean }>();
    for (const [id, base] of this.base) {
      if (this.things.has(id) || this.dropped.has(id)) continue;
      const missing = (['ours', 'theirs'] as const).filter((side) => !this.side(side).has(id));
      if (missing.length !== 1) {
        if (missing.length) this.dropped.add(id);
        continue;
      }
      const gone = missing[0]!;
      const above = base.parent === undefined ? undefined : decided.get(base.parent);
      let keep = false;
      if (above?.missing === gone) keep = above.keep;
      else if (this.touched(this.side(other(gone)), id))
        keep = this.ask('existence', id, ({ node }) => toValue(node)) === other(gone);
      decided.set(id, { missing: gone, keep });
      if (!keep) this.dropped.add(id);
    }
  }

  private decideFacts() {
    for (const id of new Set([...this.base.keys(), ...this.ours.keys(), ...this.theirs.keys()])) {
      if (this.dropped.has(id)) continue;
      const whole = this.things.get(id);
      const base = this.base.get(id);
      const ours = this.ours.get(id);
      const theirs = this.theirs.get(id);
      if (!ours || !theirs) {
        const only = (ours ?? theirs)!;
        if (!whole) this.things.set(id, { parent: only.parent, name: only.name, from: only });
        continue;
      }
      const inside = whole?.parent !== undefined && this.things.get(whole.parent)?.whole;
      if (inside) continue;

      const pick = <T>(read: (spot: Spot) => T): Spot | undefined => {
        if (read(ours) === read(theirs)) return ours;
        if (base && read(base) === read(ours)) return theirs;
        return base && read(base) === read(theirs) ? ours : undefined;
      };
      const chosen = (side: Side | undefined) => (side === 'theirs' ? theirs : ours);

      let place = pick((spot) => spot.parent);
      let named = pick((spot) => spot.name);
      if (!place) {
        place = chosen(this.ask('section', id, (spot, version) => placeIn(version, spot.parent!)));
        named ??= place;
      }
      named ??= chosen(this.ask('name', id, (spot) => spot.name ?? null));
      const container = (place === ours ? this.ours : this.theirs).get(place.parent ?? '')?.node;
      // A name only fits a section, and a field always needs one.
      const name = container && isSection(container) ? (named.name ?? place.name) : undefined;
      const from =
        whole?.from ??
        (isSingle(ours.node)
          ? (pick(({ node }) => node.content) ??
            chosen(this.ask('value', id, ({ node }) => node.content as Scalar)))
          : ours);
      this.things.set(id, { ...whole, parent: place.parent, name, from });
    }
  }

  private moveTo(id: string, side: Side) {
    const spot = this.side(side).get(id);
    const thing = this.things.get(id)!;
    if (spot) this.things.set(id, { ...thing, parent: spot.parent, name: spot.name });
    else this.things.delete(id);
  }

  /** One side moved A into B, and the other side moved B into A. */
  private untieCircles() {
    for (const id of this.things.keys()) {
      const circle = [id];
      for (
        let up = this.things.get(id)?.parent;
        up !== undefined;
        up = this.things.get(up)?.parent
      ) {
        if (up === id) {
          const moved = circle.filter((one) =>
            (['ours', 'theirs'] as const).some(
              (side) => this.side(side).get(one)?.parent !== this.base.get(one)?.parent
            )
          );
          const first = [...this.base.keys()].find((one) => moved.includes(one)) ?? id;
          const side = this.ask('section', first, (spot, version) =>
            spot.parent === undefined ? '' : placeIn(version, spot.parent)
          );
          for (const one of circle) this.moveTo(one, side ?? 'ours');
          return true;
        }
        if (circle.includes(up)) break;
        circle.push(up);
      }
    }
    return false;
  }

  /** What was moved into a removed section goes back to where it is on the other side. */
  private leaveRemoved() {
    let changed = false;
    for (const [id, { parent }] of this.things) {
      if (parent === undefined || this.things.has(parent)) continue;
      changed = true;
      const side = (['ours', 'theirs'] as const).find((one) => {
        const other = this.side(one).get(id)?.parent;
        return other !== undefined && this.things.has(other);
      });
      if (side) this.moveTo(id, side);
      else this.things.delete(id);
    }
    return changed;
  }

  /** Two different things with one name in one place. */
  private separateNames() {
    const inside = this.byParent();
    for (const [container, children] of inside) {
      const from = this.things.get(container)!.from.node;
      if (isSingle(from)) continue;
      const names = new Map<string, string>();
      for (const id of children) {
        const name = isSection(from)
          ? this.things.get(id)!.name!
          : this.nameInList(id, from.key, inside.get(id) ?? []);
        const first = name === undefined ? undefined : names.get(name);
        if (name !== undefined && first === undefined) names.set(name, id);
        if (first === undefined) continue;
        // A list may hold one name twice when one side already has it so.
        const together =
          isList(from) &&
          (['ours', 'theirs'] as const).some((side) =>
            [first, id].every((one) => {
              const spot = this.side(side).get(one);
              return spot?.parent === container && nameStep(spot.node, from.key) === name;
            })
          );
        if (together) continue;
        const newest = this.base.has(id) && !this.base.has(first) ? first : id;
        const side = this.ask('name', newest, ({ node }) => toValue(node));
        if (!side) continue;
        const version = this.side(side);
        const loser = [first, id].find((one) => {
          const spot = version.get(one);
          if (spot?.parent !== container) return true;
          return (isSection(from) ? spot.name : nameStep(spot.node, from.key)) !== name;
        })!;
        this.moveTo(loser, side);
        const spot = version.get(loser);
        const key =
          isList(from) &&
          spot &&
          (from.key === undefined ? spot.node : keyNode(spot.node, from.key));
        if (key && this.things.has(key.id))
          this.things.set(key.id, { ...this.things.get(key.id)!, from: version.get(key.id)! });
        return true;
      }
    }
    return false;
  }

  private nameInList(id: string, key: string | undefined, children: string[]) {
    const named =
      key === undefined ? id : children.find((child) => this.things.get(child)!.name === key);
    const node = named === undefined ? undefined : this.things.get(named)!.from.node;
    return node && isSingle(node) ? itemStep({ field: null, value: node.content }) : undefined;
  }

  private byParent() {
    const children = new Map<string, string[]>();
    for (const [id, { parent }] of this.things) {
      if (parent === undefined) continue;
      const list = children.get(parent);
      if (list) list.push(id);
      else children.set(parent, [id]);
    }
    return children;
  }

  private build(root: string): YValue {
    const children = this.byParent();
    const make = (id: string): Node => {
      const { from } = this.things.get(id)!;
      const ids = this.inOrder(id, new Set(children.get(id)));
      const { node } = from;
      if (isSection(node))
        return {
          ...node,
          content: new Map(ids.map((child) => [this.things.get(child)!.name!, make(child)])),
        };
      return isList(node) ? { ...node, content: ids.map(make) } : node;
    };
    return toValue(make(root));
  }

  /** The order of the side that changed it, with the new items of the other side next to their neighbour. */
  private inOrder(id: string, here: Set<string>): string[] {
    const thing = this.things.get(id)!;
    const base = idsIn(this.base.get(id)?.node);
    const ours = idsIn(this.ours.get(id)?.node);
    const theirs = idsIn(this.theirs.get(id)?.node);
    const inBase = new Set(base);
    const inOurs = new Set(ours);
    const inTheirs = new Set(theirs);
    const shared = (list: string[]) =>
      list.filter((one) => here.has(one) && inOurs.has(one) && inTheirs.has(one));
    const both = [shared(base), shared(ours), shared(theirs)] as const;
    let lead: Side = thing.whole ?? 'ours';
    if (!thing.whole && isList(thing.from.node) && !sameList(both[1], both[2])) {
      if (sameList(both[0], both[1])) lead = 'theirs';
      else if (!sameList(both[0], both[2])) {
        const names = ({ node }: Spot) =>
          isList(node)
            ? node.content.map((item, index) => itemName(item, node.key) ?? index)
            : toValue(node);
        lead = this.ask('order', id, names) ?? 'ours';
      }
    }
    const [first, second] = lead === 'ours' ? [ours, theirs] : [theirs, ours];
    const order = first.filter((one) => here.has(one));
    const placed = new Set(order);
    const inSecond = new Set(second);
    let previous: string | undefined;
    for (const one of second) {
      if (here.has(one) && !placed.has(one)) {
        let at = previous === undefined ? 0 : order.indexOf(previous) + 1;
        while (at < order.length && !inBase.has(order[at]!) && !inSecond.has(order[at]!)) at++;
        order.splice(at, 0, one);
        placed.add(one);
      }
      if (placed.has(one)) previous = one;
    }
    for (const one of here) if (!placed.has(one)) order.push(one);
    return order;
  }
}

const other = (side: Side): Side => (side === 'ours' ? 'theirs' : 'ours');
const keyNode = (item: Node, key: string) => (isSection(item) ? item.content.get(key) : undefined);
function nameStep(item: Node, key: string | undefined) {
  const value = itemName(item, key);
  return value === undefined ? undefined : itemStep({ field: null, value });
}

function placeIn(version: Version, id: string): Place {
  const { parent, name } = version.get(id)!;
  if (parent === undefined) return '';
  const above = placeIn(version, parent);
  if (name !== undefined) return `${above}/${fieldStep(name)}`;
  const list = version.get(parent)!.node as Node & { content: Node[] };
  const index = list.content.findIndex((item) => item.id === id);
  return `${above}/${itemNames(list)?.[index] ?? index}`;
}
