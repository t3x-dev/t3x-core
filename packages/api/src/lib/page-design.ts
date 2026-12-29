import {
  type FactNote,
  type FilledPage,
  fillPageDesign,
  PageDesignError,
  readPageDesign,
} from '@t3x-dev/application';
import type { AnyDB, getVerifiedTransitionCommitGraph, PageDesignRecord } from '@t3x-dev/storage';
import { pinoLogger } from '../middleware/logger';
import { factNotes } from './fact-origins';

type CommitGraph = NonNullable<Awaited<ReturnType<typeof getVerifiedTransitionCommitGraph>>>;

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

/** Pages where a reader can point at a value to see where it came from. */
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
      const notes = await factNotes(db, { projectId, commit: commitDigest, places, member });
      return fillDesign(source, commitDigest, graph, title, notes).html;
    } catch (err) {
      // The page itself is right. Losing the notes must not lose the page.
      pinoLogger.warn({ err, commitDigest }, 'page values shown without their origins');
      return filled.html;
    }
  };
  const page = await write();
  return { page, checked: input.member ? await write(input.member) : page };
}
