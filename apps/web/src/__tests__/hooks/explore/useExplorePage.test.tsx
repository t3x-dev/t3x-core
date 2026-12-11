// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { useLayoutEffect, useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { useExplorePage } from '@/hooks/explore/useExploreData';

it('loads the second page on the first enabled click', async () => {
  type Page = { items: string[]; has_more: boolean; next_cursor: string | null };
  let resolveNextPage!: (page: Page) => void;
  const load = vi.fn((query: string): Promise<Page> => {
    if (!new URLSearchParams(query).has('cursor')) {
      return Promise.resolve({ items: ['First result'], has_more: true, next_cursor: 'next' });
    }
    return new Promise((resolve) => {
      resolveNextPage = resolve;
    });
  });

  function Results() {
    const page = useExplorePage(load, 'q=field', true, (item) => item);
    const loadMore = useRef<HTMLButtonElement>(null);
    const clicked = useRef(false);
    useLayoutEffect(() => {
      // Click as soon as the first page exposes the control, before passive effects run.
      if (loadMore.current && !loadMore.current.disabled && !clicked.current) {
        clicked.current = true;
        loadMore.current.click();
      }
    });

    return (
      <>
        <ul>
          {page.data?.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        {page.data?.has_more && (
          <button
            ref={loadMore}
            type="button"
            disabled={page.morePending}
            onClick={() => void page.loadMore()}
          >
            Load more
          </button>
        )}
      </>
    );
  }

  await act(async () => {
    render(<Results />);
  });

  expect(load).toHaveBeenCalledTimes(2);
  await act(async () => {
    resolveNextPage({ items: ['Second result'], has_more: false, next_cursor: null });
  });

  expect(screen.getByText('First result')).toBeVisible();
  expect(screen.getByText('Second result')).toBeVisible();
});
