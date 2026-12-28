/** Only a web address may become a link: this value was sent by an AI tool. */
export function reportedSourceHref(url: string | undefined): string | undefined {
  if (!url) return;
  try {
    const { protocol, href } = new URL(url);
    return protocol === 'https:' || protocol === 'http:' ? href : undefined;
  } catch {
    return undefined;
  }
}

/** An edit made through a connected tool should say what led to it. Other edits happen in T3X. */
export function lacksSource(action: { channel: string }, source: unknown): boolean {
  return action.channel === 'mcp' && !source;
}
