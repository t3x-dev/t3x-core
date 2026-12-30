import {
  EXPLORE_TOPICS,
  type ExploreTopic,
  RepositoryIconSchema,
  type ShowcaseItem,
  ShowcaseItemSchema,
} from '@t3x-dev/api-client';
import { type TreeNode, treesToYValue, yvalueToTrees } from '@t3x-dev/core';
import {
  type AnyDB,
  type ExploreActivity,
  findProjectById,
  findProjectListCounts,
  findProjectOrigin,
  findProjects,
  getRepositoryAddress,
  getVerifiedTransitionCommitGraph,
  type Project,
  readExploreActivity,
  resolveRepositoryProjectWithAddress,
} from '@t3x-dev/storage';
import type { Context } from 'hono';
import { semanticContentFromTransitionState } from './commit-reading';
import { templateEditorial } from './explore-editorial';
import { publicCard } from './public-project-card';
import { countContent, readSharedMain, sharesValues } from './public-repository';
import { readVisitorRelease } from './public-template';
import { schemaEditorPicks } from './schema-editor-picks';

/** Enough for one page. Search finds everything else. */
const NEWEST = 12;
const MOST_ACTIVE = 12;
const TEXT_SHOWN = 80;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const none = (): ExploreActivity => ({ total: 0, week: [0, 0, 0, 0, 0, 0, 0] });

/** Counts what a definition checks: what must be there, and what a value may be. */
export function countRules(definition: unknown): number {
  if (Array.isArray(definition) || !isRecord(definition)) return 0;
  const inSlot = (slot: unknown): number => {
    if (!isRecord(slot)) return 0;
    const limits = [
      'enum',
      'const',
      'pattern',
      'format',
      'minimum',
      'maximum',
      'maxLength',
      'maxWords',
    ];
    return (
      limits.filter((key) => slot[key] !== undefined).length +
      (typeof slot.itemKey === 'string' ? 1 : 0) +
      (Array.isArray(slot.requiredProperties) ? slot.requiredProperties.length : 0) +
      inSlot(slot.items) +
      sum(slot.properties, inSlot)
    );
  };
  const inNode = (node: unknown): number =>
    isRecord(node)
      ? (node.required === true ? 1 : 0) +
        (Array.isArray(node.requiredSlots) ? node.requiredSlots.length : 0) +
        inSlot(node.value) +
        sum(node.slots, inSlot) +
        sum(node.children, inNode)
      : 0;
  return sum(definition.nodes, inNode);
}
const sum = (values: unknown, each: (value: unknown) => number) =>
  isRecord(values) ? Object.values(values).reduce<number>((all, value) => all + each(value), 0) : 0;

const isFile = (name: string) => /\.(ya?ml|json)$/.test(name);
function countFiles(value: unknown): number {
  if (!isRecord(value)) return 0;
  return Object.entries(value).reduce(
    (all, [name, part]) => all + (isFile(name) ? 1 : countFiles(part)),
    0
  );
}
const countParts = (value: Json) => countFiles(value) || Object.keys(value).length;

/** The values that both versions have, and the parts that only the new one has. */
export function whatChanged(before: Json, after: Json) {
  let changed: { path: string[]; before: string; after: string } | null = null;
  const added: string[] = [];
  const text = (value: unknown) =>
    ['string', 'number'].includes(typeof value) ||
    (Array.isArray(value) && value.every((v) => typeof v === 'string'))
      ? Array.from(Array.isArray(value) ? value.join(', ') : String(value))
          .slice(0, TEXT_SHOWN)
          .join('')
      : null;
  const walk = (old: Json, now: Json, path: string[]) => {
    for (const [name, value] of Object.entries(now)) {
      const at = [...path, name];
      const was = old[name];
      if (was === undefined) {
        if (isRecord(value)) added.push(name);
      } else if (isRecord(value) && isRecord(was)) walk(was, value, at);
      else if (!changed) {
        const [from, to] = [text(was), text(value)];
        if (from && to && from !== to) changed = { path: at, before: from, after: to };
      }
    }
  };
  walk(before, after, []);
  return {
    changed: changed as { path: string[]; before: string; after: string } | null,
    added: added.slice(0, 3),
  };
}

const TOPIC_TAGS: Record<ExploreTopic, readonly string[]> = {
  life: ['life', 'home', 'travel', 'family', 'health', 'garden', 'food', 'hobby'],
  work: ['work', 'product', 'meeting', 'business', 'team', 'design', 'education'],
  ai: ['ai', 'agent', 'agents', 'skill', 'prompt', 'llm'],
  infrastructure: ['infrastructure', 'devops', 'homelab', 'docker', 'kubernetes', 'configuration'],
};
const topicOf = (tags: string[]) => {
  const own = new Set(tags.map((tag) => tag.toLowerCase()));
  return EXPLORE_TOPICS.find((topic) => TOPIC_TAGS[topic].some((tag) => own.has(tag))) ?? null;
};

/** The content as people see it, without the outer name that a structure adds. */
function plainContent(
  { trees, rootValues }: { trees: TreeNode[]; rootValues?: Json },
  bound: boolean
): Json {
  const value = { ...(treesToYValue(trees) as Json), ...rootValues };
  const [only, ...others] = Object.values(value);
  return bound && !others.length && isRecord(only) ? only : value;
}

type Activity = Awaited<ReturnType<typeof readExploreActivity>>;

async function readTemplate(
  c: Context,
  db: AnyDB,
  pick: (typeof schemaEditorPicks)[number],
  activity: Activity
): Promise<ShowcaseItem | null> {
  const id = pick.canonicalName;
  const editorial = templateEditorial[id];
  const read = await readVisitorRelease(c, db, { ...pick });
  if (!read?.example || !editorial) return null;
  const { view, manifest, example } = read;
  return ShowcaseItemSchema.parse({
    id,
    kind: 'template',
    title: view.displayName ?? id,
    owner: id.split('/')[0],
    path: `/${id}`,
    icon: null,
    description: pick.reason,
    topic: editorial.topic,
    choice: editorial.choice ?? false,
    strengths: editorial.strengths,
    rules: countRules(manifest.schema ?? manifest.contribution),
    parts: countParts(example),
    values: countContent({ trees: yvalueToTrees(example as never), relations: [] }),
    versions: 1,
    uses: activity.uses.template.get(id) ?? none(),
    likes: activity.likes.get(id) ?? none(),
    createdAt: new Date(pick.selectedAt).toISOString(),
    use: {
      kind: 'template',
      name: id,
      version: pick.version,
      hash: pick.hash,
      title: view.displayName ?? id,
      content: true,
      structure: true,
    },
    example,
    madeFrom: null,
  });
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

async function readMadeFrom(
  db: AnyDB,
  project: Project,
  now: Json,
  bound: boolean
): Promise<ShowcaseItem['madeFrom']> {
  const origin = await findProjectOrigin(db, project.projectId);
  if (!origin) return null;
  // A project that became private stays unnamed.
  if (origin.sourceKind === 'project') {
    const [owner, name] = origin.sourceName.split('/');
    const source = await resolveRepositoryProjectWithAddress(db, owner!, name!);
    if (source?.project.visibility !== 'public') return null;
  }
  const start = await getVerifiedTransitionCommitGraph(
    db,
    project.projectId,
    origin.checkpointCommit
  );
  if (!start) return null;
  const { changed, added } = whatChanged(
    plainContent(semanticContentFromTransitionState(start.state), bound),
    now
  );
  if (!changed && !added.length) return null;
  return { title: origin.sourceTitle, path: `/${origin.sourceName}`, changed, added };
}

async function readProject(
  db: AnyDB,
  project: Project,
  versions: number,
  activity: Activity
): Promise<ShowcaseItem | null> {
  if (!sharesValues(project)) return null;
  const [address, main] = await Promise.all([
    getRepositoryAddress(db, project),
    readSharedMain(db, project.projectId),
  ]);
  if (!address.canonical_path || !main) return null;
  const card = publicCard(project, address, false);
  const bound = !!main.definition;
  const content = plainContent(main.content, bound);
  const rules = countRules(main.definition);
  const parts = countParts(content);
  if (!parts) return null;
  const madeFrom = await readMadeFrom(db, project, content, bound);
  return ShowcaseItemSchema.parse({
    id: project.projectId,
    kind: 'project',
    title: project.name,
    owner: card.namespace,
    path: address.canonical_path,
    icon: RepositoryIconSchema.nullable()
      .catch(null)
      .parse(card.icon ?? null),
    description: card.description,
    topic: topicOf(card.tags),
    choice: false,
    strengths: [
      ...(rules ? [`${plural(rules, 'rule')} checked on every change`] : []),
      ...(versions > 1 ? [`${plural(versions, 'version')}, each one kept`] : []),
      `${plural(parts, 'part')} you can open and use`,
    ],
    rules,
    parts,
    values: countContent({ ...main.content, relations: [] }),
    versions,
    uses: activity.uses.project.get(address.canonical_path.slice(1).toLowerCase()) ?? none(),
    likes: activity.likes.get(project.projectId) ?? none(),
    createdAt: project.createdAt.toISOString(),
    use: main.content.rootValues
      ? null
      : { kind: 'project', projectId: project.projectId, content: true, structure: bound },
    example: null,
    madeFrom,
  });
}

const score = (part: ExploreActivity | undefined) =>
  part ? part.week.reduce((all, day) => all + day, 0) * 100 + part.total : 0;

/** The public projects that people use and like most, and the newest ones. */
async function chooseProjects(db: AnyDB, activity: Activity) {
  const top = (from: Map<string, ExploreActivity>) =>
    [...from]
      .sort(([, a], [, b]) => score(b) - score(a))
      .slice(0, MOST_ACTIVE)
      .map(([key]) => key);
  const [newest, liked, used] = await Promise.all([
    findProjects(db, { visibility: 'public', limit: NEWEST, directory_search: true }),
    Promise.all(
      top(activity.likes)
        .filter((id) => !id.includes('/'))
        .map((id) => findProjectById(db, id))
    ),
    Promise.all(
      top(activity.uses.project).map(async (name) => {
        const [owner, slug] = name.split('/');
        return (await resolveRepositoryProjectWithAddress(db, owner!, slug!))?.project;
      })
    ),
  ]);
  const all = [...liked, ...used, ...newest].flatMap((project) =>
    project?.visibility === 'public' ? [[project.projectId, project] as const] : []
  );
  return [...new Map(all).values()];
}

/** One project that cannot be read must not empty the page for everyone. */
const unlessBroken = <T>(read: Promise<T>) => read.catch(() => null);

export async function readExploreShowcase(c: Context, db: AnyDB) {
  const activity = await readExploreActivity(db);
  const projects = await chooseProjects(db, activity);
  const counts = await findProjectListCounts(
    db,
    projects.map((project) => project.projectId)
  );
  const items = await Promise.all([
    ...schemaEditorPicks.map((pick) => unlessBroken(readTemplate(c, db, pick, activity))),
    ...projects.map((project) =>
      unlessBroken(
        readProject(db, project, counts.get(project.projectId)?.commitsCount ?? 0, activity)
      )
    ),
  ]);
  return { items: items.filter((item) => item !== null) };
}
