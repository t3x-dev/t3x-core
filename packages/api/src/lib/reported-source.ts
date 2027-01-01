import type { Material } from '@t3x-dev/core';
import {
  type AnyDB,
  findMaterialById,
  type QuoteContext,
  type ReportedSourceInput,
} from '@t3x-dev/storage';
import { hasParts, readMaterialPages } from './material-pages';
import { commentUri, findComment } from './pull-request-comments';
import { hasReadableText, pagesWithQuote, quoteContext } from './source-quote';

/** The author can fix every one of these, so the message says how. */
export class ReportedSourceError extends Error {}

function pageList(pages: number[]): string {
  const shown = pages.slice(0, 5).join(', ');
  return pages.length > 5 ? `${shown} and ${pages.length - 5} more` : shown;
}

/**
 * Check words quoted from a saved file or a comment before the edit is saved. Finding them proves that
 * they are there, not that they justify the edit. A person decides that in Review.
 */
export async function resolveReportedSource(
  db: AnyDB,
  projectId: string,
  source: {
    quote: string;
    url?: string;
    file?: { material_id: string; page?: number; from_image?: boolean };
    comment?: { pull_request_number: number; id: string };
  }
): Promise<ReportedSourceInput> {
  const { file, comment, ...reported } = source;
  if (comment) {
    const address = { pullRequest: comment.pull_request_number, id: comment.id };
    const found = await findComment(db, projectId, address);
    if (!found)
      throw new ReportedSourceError(
        `Pull request ${address.pullRequest} has no comment ${address.id}.`
      );
    if (!quoteContext(found.comment.body, source.quote))
      throw new ReportedSourceError('These words are not in the comment. Copy them exactly.');
    return { quote: source.quote, url: commentUri(projectId, address) };
  }
  if (!file) return reported;
  const { material_id: materialId, page, from_image: fromImage } = file;
  const material = await findMaterialById(db, materialId);
  if (!material || material.project_id !== projectId || material.archived_at)
    throw new ReportedSourceError(`File ${materialId} is not available in this project.`);
  const unreadable: ReportedSourceInput = {
    ...reported,
    file: { materialId, ...(page ? { page } : {}), check: 'unreadable' },
  };
  if (material.source_type === 'image') {
    if (page) throw new ReportedSourceError('An image has no pages. Send it without a page.');
    return unreadable;
  }

  const texts = await readMaterialPages(db, material);
  const pages = hasParts(material) ? [] : texts;
  if (!pages.length) {
    if (page)
      throw new ReportedSourceError(
        'T3X has no page numbers for this file. Send the quote without a page.'
      );
    const context = quoteContext(texts.join('') || material.content_text, source.quote);
    if (context) return { ...reported, file: { materialId, check: 'found', ...context } };
    throw new ReportedSourceError('These words are not in the file. Copy them exactly.');
  }

  if (page && page > pages.length)
    throw new ReportedSourceError(`This file has ${pages.length} pages. Page ${page} is not one.`);
  const found = pagesWithQuote(pages, source.quote);
  const foundOn = (at: number): ReportedSourceInput => ({
    ...reported,
    file: {
      materialId,
      page: at,
      check: 'found',
      ...contextOnPage(pages, at, source.quote),
    },
  });
  if (page) {
    if (found.includes(page)) return foundOn(page);
    if (fromImage || !hasReadableText(pages[page - 1]!)) return unreadable;
    throw new ReportedSourceError(
      found.length
        ? `These words are not on page ${page}. They are on page ${pageList(found)}.`
        : `These words are not on page ${page}, or on any other page. Copy them exactly, or set from_image when they are inside a picture.`
    );
  }
  if (found.length === 1) return foundOn(found[0]!);
  throw new ReportedSourceError(
    found.length
      ? `These words are on page ${pageList(found)}. Send the page you mean.`
      : 'These words are not in the text of this file. Copy them exactly, or send the page when they are on a scanned page.'
  );
}

/** Stay on the page, unless the words themselves run on to the next one. */
function contextOnPage(pages: string[], page: number, quote: string): QuoteContext | null {
  return (
    quoteContext(pages[page - 1]!, quote) ??
    quoteContext(pages.slice(page - 1, page + 1).join('\n'), quote)
  );
}

/** Where saved words are now, for a source that was recorded without a page. */
export async function locateQuote(
  db: AnyDB,
  material: Material,
  quote: string
): Promise<{ found: boolean; pages: number[] } & QuoteContext> {
  if (material.source_type === 'image') return { found: false, pages: [] };
  const text = await readMaterialPages(db, material);
  // A part is only how the assistant reads a long file. To a person, the words are in the file.
  const pages = hasParts(material) ? [] : pagesWithQuote(text, quote);
  const first = pages[0];
  const context = first
    ? contextOnPage(text, first, quote)
    : quoteContext((hasParts(material) && text.join('')) || material.content_text, quote);
  return { found: !!context, pages, ...context };
}
