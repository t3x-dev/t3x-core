/** Links open in a new tab. The page has no scripts, no session and no storage. */
export const PAGE_SANDBOX = 'allow-popups allow-popups-to-escape-sandbox';

/**
 * A page inside a frame takes addresses from the page around it, so a link to one of its own parts
 * has to name the framed page. Values are escaped, so no text of a person looks like this.
 */
export const framedPage = (page: string) => page.replaceAll('<a href="#', '<a href="about:srcdoc#');
