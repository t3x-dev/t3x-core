import { describe, expect, it } from 'vitest';
import { isLinkOfUser } from '../lib/workspace-assistant/link-tools';

const said = (content: string, role: 'user' | 'assistant' = 'user') => [
  { hash: 'h', role, content },
];

describe('links that the assistant may open', () => {
  it.each([
    ['See https://a.com/x?y=1.', 'https://a.com/x?y=1'],
    ['请看(https://a.com/x)。', 'https://a.com/x'],
    ['look at a.com/guide/ today', 'https://a.com/guide'],
    ['https://a.com/%E6%8C%87%E5%8D%97', 'https://a.com/%E6%8C%87%E5%8D%97'],
    ['https://a.com/指南', 'https://a.com/%E6%8C%87%E5%8D%97'],
  ])('opens a link the user wrote: %s', (content, url) => {
    expect(isLinkOfUser(said(content), url)).toBe(true);
  });
  it.each([
    ['See https://a.com/x', 'https://a.com/x?data=secret'],
    ['See https://a.com/x', 'https://a.co'],
    ['See https://nota.com', 'https://a.com'],
    ['No link here', 'https://a.com'],
    ['No link here', 'https://'],
  ])('does not open any other address: %s', (content, url) => {
    expect(isLinkOfUser(said(content), url)).toBe(false);
  });
  it('does not take a link from its own earlier reply', () => {
    expect(isLinkOfUser(said('https://a.com/x', 'assistant'), 'https://a.com/x')).toBe(false);
  });
});
