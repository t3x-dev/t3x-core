// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useDocumentTitle } from '@/hooks/shared/useDocumentTitle';

function Page({ title }: { title: string | null }) {
  useDocumentTitle(title);
  return null;
}
beforeEach(() => {
  document.title = 'Route';
});

it('puts the name back when the framework writes its own after a navigation', async () => {
  const { unmount } = render(<Page title="Schema · sam/trip · T3X" />);
  expect(document.title).toBe('Schema · sam/trip · T3X');
  document.title = 'Next route';
  await waitFor(() => expect(document.title).toBe('Schema · sam/trip · T3X'));
  unmount();
  expect(document.title).toBe('Next route');
});

it('follows a new name and the page inside a page', () => {
  const outer = render(<Page title="Outer" />);
  const inner = render(<Page title="Inner" />);
  expect(document.title).toBe('Inner');
  inner.unmount();
  expect(document.title).toBe('Outer');
  outer.rerender(<Page title="Renamed" />);
  expect(document.title).toBe('Renamed');
  outer.rerender(<Page title={null} />);
  expect(document.title).toBe('Route');
});
