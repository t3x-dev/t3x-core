import { createHash } from 'node:crypto';
import {
  checkLinks,
  checkPage,
  documentValue,
  type FactNote,
  type FactPlace,
  type FilledPage,
  factKey,
  fillPageDesign,
  PageDesignError,
  type PageValue,
  placeInFile,
  readPageDesign,
  readYamlFile,
  valueAt,
} from '@t3x-dev/application';
import type { AnyDB, getVerifiedTransitionCommitGraph, PageDesignRecord } from '@t3x-dev/storage';
import { pinoLogger } from '../middleware/logger';
import { factNotes, factOrigins } from './fact-origins';

export type CommitGraph = NonNullable<Awaited<ReturnType<typeof getVerifiedTransitionCommitGraph>>>;

export function fillDesign(
  source: string,
  commitDigest: string,
  graph: CommitGraph,
  title: string,
  notes?: ReadonlyMap<string, FactNote>
) {
  return fillPageDesign({
    design: readPageDesign(source),
    commitDigest,
    commit: graph.commit,
    state: graph.state,
    title,
    notes,
  });
}

/** A design may only be proposed when every place exists and no value is typed into it. */
export function checkedDesign(
  source: string,
  commitDigest: string,
  graph: CommitGraph,
  title: string
) {
  const { missing, copied, notShown, text } = fillDesign(source, commitDigest, graph, title);
  const problems = [
    ...missing.map((path) => `This version has no field "${path}".`),
    ...copied.map((value) => `"${value.slice(0, 80)}" is typed into the design. Use its field.`),
  ];
  // A caller that got one path wrong needs to see how the others are written.
  if (missing.length && notShown.length)
    problems.push(`Fields this design does not use: ${notShown.slice(0, 40).join(', ')}.`);
  if (problems.length) throw new PageDesignError(problems);
  const digest = `sha256:${createHash('sha256').update(source, 'utf8').digest('hex')}`;
  return { digest, notShown, text };
}

/** Null when a later version grew past what the design can draw. The simple page still works. */
export function fillSavedDesign(
  design: Pick<PageDesignRecord, 'source'>,
  commitDigest: string,
  graph: CommitGraph,
  title: string
) {
  try {
    return fillDesign(design.source, commitDigest, graph, title);
  } catch (error) {
    if (!(error instanceof PageDesignError)) throw error;
    pinoLogger.warn({ commitDigest, problems: error.problems }, 'saved page design does not fit');
    return null;
  }
}

/** The value at an address that a note links to: a commit, or a line of the YAML file. */
async function valuesBehindLinks(
  db: AnyDB,
  input: { projectId: string; commitDigest: string; places: readonly FactPlace[]; file: unknown }
) {
  const { projectId, commitDigest, places, file } = input;
  const origins = await factOrigins(db, projectId, commitDigest, places);
  return (href: string, place: FactPlace): PageValue | undefined => {
    const { pathname, searchParams } = new URL(href, 'https://t3x.invalid');
    const commit = searchParams.get('commit');
    if (pathname.endsWith('/history')) {
      const origin = origins.get(factKey(place));
      return origin?.digest === commit ? (origin?.value as PageValue | undefined) : undefined;
    }
    const line = searchParams.get('line');
    if (commit !== commitDigest || searchParams.get('share') !== 'yaml' || !line) return undefined;
    return file === null ? undefined : valueAt(file as PageValue, JSON.parse(line));
  };
}

/**
 * Pages where a reader can point at a value to see where it came from. No AI takes part: each page
 * is read back and compared with the YAML file of the version, and each link is followed. A page
 * that says anything else is not handed out, and a link that leads elsewhere is left out.
 */
export async function pagesWithOrigins(
  db: AnyDB,
  input: {
    projectId: string;
    source: string;
    commitDigest: string;
    graph: CommitGraph;
    title: string;
    filled: FilledPage;
    member?: { repositoryPath?: string };
  }
) {
  const { projectId, source, commitDigest, graph, title, filled, member } = input;
  const places = filled.facts;
  const inFile = (place: FactPlace) => placeInFile(graph.state, place);
  const fill = (notes: ReadonlyMap<string, FactNote>) =>
    fillDesign(source, commitDigest, graph, title, notes);
  const lost = (err: unknown) => {
    // The page itself is right. Losing the notes must not lose the page.
    pinoLogger.warn({ err, commitDigest }, 'page values shown without their origins');
    return filled;
  };
  const file = readYamlFile({ commitDigest, commit: graph.commit, state: graph.state });
  const writeOwn = async () => {
    const notes = await factNotes(db, { projectId, commit: commitDigest, places, member, inFile });
    const page = fill(notes);
    const behind = await valuesBehindLinks(db, { projectId, commitDigest, places, file });
    const links = checkLinks(page.html, page.noted, behind);
    if (!links.different.length) return { page, links };
    pinoLogger.error({ commitDigest, links: links.different }, 'page links lead elsewhere');
    const wrong = new Set(links.different.map(({ place, href }) => factKey([...place, href])));
    const kept = new Map(
      [...notes].map(([key, note]): [string, FactNote] => [
        key,
        {
          ...note,
          links: note.links?.filter(
            ({ href }) => !wrong.has(factKey([...(JSON.parse(key) as string[]), href]))
          ),
        },
      ])
    );
    return { page: fill(kept), links };
  };
  const [open, own] = await Promise.all([
    factNotes(db, { projectId, commit: commitDigest, places }).then(fill).catch(lost),
    member ? writeOwn().catch((err) => ({ page: lost(err), links: null })) : null,
  ]);
  const compare = (page: FilledPage) => {
    // Without notes the page does not say where its values are, so there is nothing to compare.
    const [first] = page.noted;
    if (!first) return null;
    // The file leaves out the name of a single root, and the places on the page have it.
    const document =
      file === null
        ? documentValue(graph.state)
        : inFile(first).length < first.length
          ? { [first[0]!]: file as PageValue }
          : (file as PageValue);
    return checkPage(page.html, document, page.noted);
  };
  const checks = [compare(open), own && compare(own.page)];
  const values = checks.find((result) => result?.different.length) ?? checks[0] ?? null;
  const check = values && { ...values, links: own?.links ?? null };
  if (check?.different.length) {
    pinoLogger.error(
      { commitDigest, places: check.different.map(({ place }) => place) },
      'page values differ from the version'
    );
    return { page: null, checked: null, check };
  }
  return { page: open.html, checked: (own?.page ?? open).html, check };
}
