// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProjectSettingsNav } from '@/components/project/settings/ProjectSettingsNav';

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.reducedMotion;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderSettings() {
  return render(
    <>
      <ProjectSettingsNav />
      <section id="general" tabIndex={-1}>
        General content
      </section>
      <section id="export" tabIndex={-1}>
        Export content
      </section>
      <section id="danger" tabIndex={-1}>
        Danger content
      </section>
    </>
  );
}

it('keeps section links non-draggable and leaves modified clicks to the browser', () => {
  const { container } = renderSettings();
  const link = screen.getByRole('link', { name: 'Move or copy' });
  const target = document.getElementById('export')!;
  target.scrollIntoView = vi.fn();
  expect(link).toHaveAttribute('href', '#export');
  expect(link).toHaveAttribute('draggable', 'false');
  expect(fireEvent.contextMenu(link)).toBe(true);

  const handled: boolean[] = [];
  container.addEventListener('click', (event) => {
    handled.push(event.defaultPrevented);
    event.preventDefault(); // JSDOM would follow modified clicks in the current window.
  });
  fireEvent.click(link, { metaKey: true });
  fireEvent.click(link, { ctrlKey: true });
  expect(handled).toEqual([false, false]);
  expect(target.scrollIntoView).not.toHaveBeenCalled();
  expect(window.location.hash).toBe('');

  fireEvent.click(link);
  expect(handled.at(-1)).toBe(true);
  expect(target).toHaveFocus();
  expect(window.location.hash).toBe('#export');
});

it('restores a Settings fragment when the addressed section loads', async () => {
  window.history.replaceState(null, '', '/owner/repo/settings#integrity');
  const scroll = vi.fn();
  const view = render(<ProjectSettingsNav />);
  view.rerender(
    <>
      <ProjectSettingsNav />
      <section
        id="integrity"
        ref={(node) => {
          if (node) node.scrollIntoView = scroll;
        }}
        tabIndex={-1}
      >
        Integrity content
      </section>
    </>
  );
  await waitFor(() =>
    expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'instant', block: 'start' })
  );
  expect(document.getElementById('integrity')).toHaveFocus();
  expect(window.location.hash).toBe('#integrity');
});

it('focuses the real section after a placeholder with the same id has been replaced', async () => {
  window.history.replaceState(null, '', '/owner/repo/settings#access');
  const scroll = vi.fn();
  const view = render(
    <>
      <ProjectSettingsNav />
      <section key="loading" id="access">
        <output data-settings-deferred>Loading…</output>
      </section>
    </>
  );
  expect(document.getElementById('access')).not.toHaveFocus();
  view.rerender(
    <>
      <ProjectSettingsNav />
      <section
        key="ready"
        id="access"
        tabIndex={-1}
        ref={(node) => {
          if (node) node.scrollIntoView = scroll;
        }}
      >
        Project access
      </section>
    </>
  );
  await waitFor(() => expect(document.getElementById('access')).toHaveFocus());
  expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' });
});

it('restores a repeated fragment on a cached return without losing the Community origin', async () => {
  const state = { repositorySettingsReturn: { projectId: 'one', source: '/owner/repo/community' } };
  window.history.replaceState(state, '', '/owner/repo/settings?test=1#access#access');
  const scroll = vi.fn();
  render(
    <>
      <ProjectSettingsNav />
      <section
        id="access"
        ref={(node) => {
          if (node) node.scrollIntoView = scroll;
        }}
        tabIndex={-1}
      >
        Project access
      </section>
    </>
  );
  await waitFor(() => expect(document.getElementById('access')).toHaveFocus());
  expect(scroll).toHaveBeenCalledOnce();
  expect(window.location.hash).toBe('#access');
  expect(window.location.search).toBe('?test=1');
  expect(window.history.state).toEqual(state);
});

it('leaves unrelated fragments alone', () => {
  window.history.replaceState(null, '', '/owner/repo/settings#general#other');
  renderSettings();
  expect(window.location.hash).toBe('#general#other');
  expect(document.getElementById('general')).not.toHaveFocus();
});

it('mobile section navigation preserves the route, focuses the destination, and respects reduced motion', async () => {
  window.history.replaceState(null, '', '/owner/repo/settings?returnTo=%2Fowner%2Frepo');
  document.documentElement.dataset.reducedMotion = 'true';
  renderSettings();
  const danger = document.getElementById('danger')!;
  const scroll = vi.fn();
  danger.scrollIntoView = scroll;

  fireEvent.change(screen.getByRole('combobox', { name: 'Settings section' }), {
    target: { value: 'danger' },
  });

  expect(scroll).toHaveBeenCalledWith({ behavior: 'instant', block: 'start' });
  expect(danger).toHaveFocus();
  expect(window.location.pathname).toBe('/owner/repo/settings');
  expect(window.location.search).toBe('?returnTo=%2Fowner%2Frepo');
  expect(window.location.hash).toBe('#danger');
  await waitFor(() => expect(screen.queryByRole('option', { name: 'AI defaults' })).toBeNull());
});

it('keeps the final short section selected at the bottom instead of highlighting the previous section', async () => {
  renderSettings();
  vi.spyOn(document.getElementById('general')!, 'getBoundingClientRect').mockReturnValue({
    top: -1000,
    bottom: -500,
  } as DOMRect);
  vi.spyOn(document.getElementById('export')!, 'getBoundingClientRect').mockReturnValue({
    top: -100,
    bottom: 400,
  } as DOMRect);
  vi.spyOn(document.getElementById('danger')!, 'getBoundingClientRect').mockReturnValue({
    top: window.innerHeight - 200,
    bottom: window.innerHeight,
  } as DOMRect);
  fireEvent.scroll(document);

  await waitFor(() =>
    expect(screen.getByRole('combobox', { name: 'Settings section' })).toHaveValue('danger')
  );
  expect(screen.getByRole('link', { name: 'Danger zone' })).toHaveAttribute('aria-current', 'true');
});

it('tracks the chosen section when multiple destinations share one scroll position', async () => {
  renderSettings();
  for (const [id, top] of [
    ['general', -400],
    ['export', 330],
    ['danger', 520],
  ] as const) {
    const section = document.getElementById(id)!;
    section.scrollIntoView = vi.fn();
    vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({
      top,
      bottom: top + 148,
    } as DOMRect);
  }
  for (const name of ['Move or copy', 'Danger zone', 'Move or copy']) {
    const link = screen.getByRole('link', { name });
    fireEvent.click(link);
    expect(document.activeElement?.scrollIntoView).toHaveBeenCalledWith({
      behavior: 'instant',
      block: 'start',
    });
    await waitFor(() => expect(link).toHaveAttribute('aria-current', 'true'));
    expect(document.activeElement?.id).toBe(link.getAttribute('href')?.slice(1));
  }

  vi.mocked(document.getElementById('export')!.getBoundingClientRect).mockReturnValue({
    top: -100,
    bottom: 48,
  } as DOMRect);
  fireEvent.scroll(document);
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Danger zone' })).toHaveAttribute(
      'aria-current',
      'true'
    )
  );
});

it('keeps a clicked target in view through late layout changes until the reader scrolls', () => {
  let resize = () => {};
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = vi.fn();
      disconnect = disconnect;
    }
  );
  renderSettings();
  const section = document.getElementById('export')!;
  const scroll = vi.fn();
  section.scrollIntoView = scroll;
  const offset = vi.spyOn(section, 'offsetTop', 'get').mockReturnValue(900);
  vi.spyOn(section, 'getBoundingClientRect').mockReturnValue({ top: 900 } as DOMRect);
  fireEvent.click(screen.getByRole('link', { name: 'Move or copy' }));
  expect(disconnect).not.toHaveBeenCalled();
  resize();
  expect(scroll).toHaveBeenCalledExactlyOnceWith({ behavior: 'smooth', block: 'start' });
  offset.mockReturnValue(1250);
  resize();
  expect(scroll).toHaveBeenCalledTimes(2);
  expect(scroll).toHaveBeenLastCalledWith({ behavior: 'instant', block: 'start' });
  fireEvent.wheel(document);
  expect(disconnect).toHaveBeenCalled();
});
