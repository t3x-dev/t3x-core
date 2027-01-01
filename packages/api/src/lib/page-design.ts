import { createHash } from 'node:crypto';
import {
  checkPage,
  documentValue,
  type FactNote,
  type FilledPage,
  fillPageDesign,
  PageDesignError,
  placeInFile,
  readPageDesign,
} from '@t3x-dev/application';
import type { AnyDB, getVerifiedTransitionCommitGraph, PageDesignRecord } from '@t3x-dev/storage';
import { pinoLogger } from '../middleware/logger';
import { factNotes } from './fact-origins';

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

/**
 * Pages where a reader can point at a value to see where it came from. The page for readers is read
 * back and compared with the version. A page that says anything else is not handed out.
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
  const { projectId, source, commitDigest, graph, title, filled } = input;
  const write = async (member?: { repositoryPath?: string }) => {
    try {
      const places = filled.facts;
      const notes = await factNotes(db, {
        projectId,
        commit: commitDigest,
        places,
        member,
        inFile: (place) => placeInFile(graph.state, place),
      });
      return fillDesign(source, commitDigest, graph, title, notes);
    } catch (err) {
      // The page itself is right. Losing the notes must not lose the page.
      pinoLogger.warn({ err, commitDigest }, 'page values shown without their origins');
      return filled;
    }
  };
  const [open, own] = await Promise.all([write(), input.member ? write(input.member) : null]);
  // Without notes the page does not say where its values are, so there is nothing to compare.
  const check = open.noted.length
    ? checkPage(open.html, documentValue(graph.state), open.noted)
    : null;
  if (check?.different.length) {
    pinoLogger.error(
      { commitDigest, places: check.different.map(({ place }) => place) },
      'page values differ from the version'
    );
    return { page: null, checked: null, check };
  }
  return { page: open.html, checked: (own ?? open).html, check };
}
