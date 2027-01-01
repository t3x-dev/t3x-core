import { useEffect } from 'react';

const titles: { text: string }[] = [];
/** What the framework wrote, for when no page names itself. */
let written = '';
let observer: MutationObserver | undefined;

function apply() {
  const own = titles.at(-1)?.text;
  if (own === undefined || document.title === own) return;
  written = document.title;
  document.title = own;
}

/**
 * Names the browser tab after something only the client knows, such as a repository. Next.js writes
 * the title of the route again after a navigation, so this puts the name back. The page that
 * named itself last wins. `null` leaves the title alone.
 */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (title === null) return;
    const entry = { text: title };
    if (!titles.length) written = document.title;
    titles.push(entry);
    if (document.title !== title) document.title = title;
    observer ??= new MutationObserver(apply);
    observer.observe(document.head, { childList: true, characterData: true, subtree: true });
    return () => {
      titles.splice(titles.indexOf(entry), 1);
      if (titles.length) {
        document.title = titles.at(-1)!.text;
        return;
      }
      observer?.disconnect();
      if (document.title === title) document.title = written;
    };
  }, [title]);
}
