import { fillPageDesign, PageDesignError, readPageDesign } from '@t3x-dev/application';
import type { getVerifiedTransitionCommitGraph, PageDesignRecord } from '@t3x-dev/storage';
import { pinoLogger } from '../middleware/logger';

type CommitGraph = NonNullable<Awaited<ReturnType<typeof getVerifiedTransitionCommitGraph>>>;

export function fillDesign(
  source: string,
  commitDigest: string,
  graph: CommitGraph,
  title: string
) {
  return fillPageDesign({
    design: readPageDesign(source),
    commitDigest,
    commit: graph.commit,
    state: graph.state,
    title,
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
