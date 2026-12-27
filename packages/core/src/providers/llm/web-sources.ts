interface WebSource {
  url?: string;
  title?: string;
}

/**
 * Keep every cited page as a visible link. Providers return citations beside
 * the text, and the text alone does not always name its source.
 */
export function withWebSources(text: string, sources: readonly WebSource[] = []): string {
  const links: string[] = [];
  for (const { url } of sources) {
    if (!url || text.includes(`](${url}`)) continue;
    let page: URL;
    try {
      page = new URL(url);
    } catch {
      continue;
    }
    if (page.protocol !== 'https:' && page.protocol !== 'http:') continue;
    const target = page.href.replaceAll('(', '%28').replaceAll(')', '%29');
    const link = `[${page.hostname.replace(/^www\./, '')}](${target})`;
    if (!text.includes(link) && !links.includes(link)) links.push(link);
  }
  if (!links.length) return text;
  const end = text.trimEnd();
  return `${end} (${links.join(', ')})${text.slice(end.length)}`;
}
