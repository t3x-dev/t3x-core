/** References open the owner's own panel, so in a copy they are plain words. */
export const copyableReply = (text: string) =>
  text.replace(/\[([^\]]*)\]\(#workspace-[^)\s]*\)/g, '$1').trim();

/** A whole chat as Markdown, to paste into another tool or a document. */
export function copyableChat(name: string, turns: { role: string; content: string }[]) {
  const said = turns.flatMap(({ role, content }) =>
    role === 'user'
      ? ['**You:**\n\n' + content.trim()]
      : role === 'assistant'
        ? ['**T3X:**\n\n' + copyableReply(content)]
        : []
  );
  return ['# ' + name, ...said].join('\n\n') + '\n';
}
