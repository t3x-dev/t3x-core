/**
 * URL Parser
 *
 * Fetches URLs, extracts main content using Mozilla Readability,
 * converts to Markdown, and splits into paragraphs.
 */

import { sha256 } from '@t3x-dev/core';
import { fetchOutgoingPage, isBlockedUrl } from '../outgoing-request';
import { extractArticle } from './html-converter';
import { splitIntoParagraphs } from './paragraph-splitter';
import type { ImportMetadata, ParseResult } from './types';
import { trySpecialUrlParse } from './url-handlers';

// Security guardrails
const FETCH_TIMEOUT_MS = 30000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_CACHE_ENTRIES = 100;

// Simple URL cache (5 min TTL, max entries capped)
const urlCache = new Map<string, { result: ParseResult; expires: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function getCached(url: string): ParseResult | null {
  const entry = urlCache.get(url);
  if (entry && entry.expires > Date.now()) return entry.result;
  if (entry) urlCache.delete(url);
  return null;
}

function setCache(url: string, result: ParseResult): void {
  // Evict expired entries and enforce max size
  if (urlCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [key, entry] of urlCache.entries()) {
      if (entry.expires <= now) urlCache.delete(key);
    }
    // If still at capacity, delete oldest entry
    if (urlCache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = urlCache.keys().next().value;
      if (firstKey) urlCache.delete(firstKey);
    }
  }
  urlCache.set(url, { result, expires: Date.now() + CACHE_TTL_MS });
}

/**
 * Fetch a URL and parse its content into paragraphs.
 */
export async function parseUrl(url: string): Promise<ParseResult> {
  // Check cache
  const cached = getCached(url);
  if (cached) return cached;

  if (await isBlockedUrl(url)) throw new Error('URL is not a public web address');

  // Try specialized URL handlers first (GitHub, Reddit, etc.)
  const specialResult = await trySpecialUrlParse(url);
  if (specialResult) {
    setCache(url, specialResult);
    return specialResult;
  }

  let response: Response;
  try {
    response = await fetchOutgoingPage(
      url,
      {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        headers: {
          'User-Agent': 'T3X-Importer/1.0',
          Accept: 'text/html,application/xhtml+xml,text/plain,text/markdown',
        },
      },
      MAX_RESPONSE_BYTES + 1
    );
  } catch (err) {
    throw new Error(`Failed to fetch URL: ${err instanceof Error ? err.message : 'Network error'}`);
  }

  if (!response.ok) {
    throw new Error(`URL returned HTTP ${response.status}`);
  }

  // Check content length
  const contentLength = response.headers.get('content-length');
  if (contentLength && parseInt(contentLength, 10) > MAX_RESPONSE_BYTES) {
    throw new Error(`Content too large: ${contentLength} bytes (max: ${MAX_RESPONSE_BYTES})`);
  }

  const contentType = response.headers.get('content-type') ?? '';
  // A PDF or an image read as text would be noise that looks like a page.
  if (
    contentType &&
    !/^(text\/|application\/([\w.+-]*\+)?(xml|xhtml|json))/i.test(contentType.trim())
  )
    throw new Error(
      `This link opens a file (${contentType.split(';')[0]}), not a web page. Attach the file.`
    );
  const rawText = await response.text();

  // Truncate if needed
  const truncated = rawText.length > MAX_RESPONSE_BYTES;
  const text = truncated ? rawText.slice(0, MAX_RESPONSE_BYTES) : rawText;

  let markdown: string;
  let title: string | undefined;
  let author: string | undefined;
  let publishedAt: string | undefined;
  let excerpt: string | undefined;
  let siteName: string | undefined;

  if (contentType.includes('text/plain') || contentType.includes('text/markdown')) {
    // Plain text or markdown — use directly
    markdown = text;
  } else {
    // HTML — extract with Readability + convert to markdown
    const extracted = extractArticle(text, url);
    markdown = extracted.markdown;
    title = extracted.title;
    author = extracted.metadata.author;
    publishedAt = extracted.metadata.published_at;
    excerpt = extracted.metadata.excerpt;
    siteName = extracted.metadata.site_name;
  }

  const paragraphs = splitIntoParagraphs(markdown);
  const contentHash = sha256(text);

  const metadata: ImportMetadata = {
    source_type: 'url',
    source_url: url,
    title,
    author,
    published_at: publishedAt,
    excerpt,
    site_name: siteName,
    content_hash: contentHash,
    content_length: text.length,
    content_truncated: truncated,
    imported_at: new Date().toISOString(),
  };

  const result: ParseResult = {
    paragraphs,
    metadata,
    raw_text: markdown,
  };

  setCache(url, result);
  return result;
}
