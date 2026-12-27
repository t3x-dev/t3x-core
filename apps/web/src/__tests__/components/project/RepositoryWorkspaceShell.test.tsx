// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Tool } from '@/components/workspace-shell/shell';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tool = (id: string, label: string): Tool => ({
  id,
  label,
  icon: FileText,
  tone: 'blue',
  entries: [{ section: 'common' }],
  render: () => <p>{label} content</p>,
});

function mount() {
  return render(
    <WorkspaceShell
      title="Workspace"
      current="thread"
      appearance="cards"
      onMessage={() => {}}
      threads={[{ id: 'thread', name: 'Chat', messages: [] }]}
      tools={[tool('draft', 'Draft'), tool('local', 'Local')]}
    />
  );
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const panel = () => within(screen.getByRole('tabpanel'));
const field = (name: string) => screen.getByRole('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const choose = (name: string) => fireEvent.click(panel().getByRole('button', { name }));

describe('Repository Workspace Shell', () => {
  it('lists open versions in tab order and moves focus to the selected tab without replacing it', async () => {
    mount();
    const draft = 'Draft';
    const local = 'Local';
    click('Open tools');
    choose(draft);
    click('Add tool');
    choose(local);
    click('Add tool');
    const openMenu = async () => {
      fireEvent.keyDown(button('All tabs'), { key: 'Enter' });
      return within(await screen.findByRole('menu', { name: 'All tabs' }));
    };
    const menu = await openMenu();
    expect(menu.getAllByRole('menuitemradio').map((item) => item.textContent)).toEqual([
      draft,
      local,
      'Choose a tool',
    ]);
    expect(menu.getByRole('menuitemradio', { checked: true })).toHaveTextContent('Choose a tool');
    expect(menu.getByRole('menuitemradio', { checked: true })).toHaveFocus();
    fireEvent.click(menu.getByRole('menuitemradio', { name: draft }));
    await waitFor(() => expect(screen.getByRole('tab', { name: draft })).toHaveFocus());
    expect(screen.getByRole('tabpanel', { name: draft })).toBeVisible();
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    click('Close ' + local);
    const remaining = await openMenu();
    expect(remaining.getByRole('menuitemradio', { checked: true })).toHaveTextContent(draft);
    expect(remaining.queryByRole('menuitemradio', { name: local })).toBeNull();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    await waitFor(() => expect(button('All tabs')).toHaveFocus());
    expect(screen.getByRole('tab', { name: draft })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps a clipped close target out of the strip until its entire tab fits', () => {
    mount();
    click('Open tools');
    const list = screen.getByRole('tablist');
    const tab = screen.getByRole('tab').parentElement!;
    const frame = (left: number, width: number) =>
      ({ left, width, right: left + width }) as DOMRect;
    vi.spyOn(list, 'getBoundingClientRect').mockReturnValue(frame(100, 300));
    const bounds = vi.spyOn(tab, 'getBoundingClientRect').mockReturnValue(frame(0, 128));
    fireEvent.scroll(list);
    expect(tab).toHaveAttribute('data-clipped');
    expect(tab).toHaveAttribute('data-fragment');
    bounds.mockReturnValue(frame(40, 208));
    fireEvent.scroll(list);
    expect(tab).not.toHaveAttribute('data-fragment');
    expect(tab.style.getPropertyValue('--tab-inset')).toBe('66px');
    bounds.mockReturnValue(frame(280, 128));
    fireEvent.scroll(list);
    expect(tab.style.getPropertyValue('--tab-inset')).toBe('');
    expect(tab).toHaveAttribute('data-clipped');
    expect(tab).not.toHaveAttribute('data-fragment');
    bounds.mockReturnValue(frame(120, 128));
    fireEvent.scroll(list);
    expect(tab).not.toHaveAttribute('data-clipped');
    expect(tab).not.toHaveAttribute('data-fragment');
  });

  it('converts vertical wheel input only when the tab strip can move in that direction', () => {
    mount();
    click('Open tools');
    const list = screen.getByRole('tablist');
    const wheel = (input: WheelEventInit) => fireEvent.wheel(list, { cancelable: true, ...input });
    expect(wheel({ deltaY: 60 })).toBe(true);
    Object.defineProperties(list, { clientWidth: { value: 300 }, scrollWidth: { value: 800 } });
    expect(wheel({ deltaY: -40 })).toBe(true);
    expect(wheel({ deltaY: 40, ctrlKey: true })).toBe(true);
    expect(wheel({ deltaX: 50, deltaY: 2 })).toBe(true);
    expect(list.scrollLeft).toBe(0);
    expect(wheel({ deltaY: 60 })).toBe(false);
    expect(list.scrollLeft).toBe(60);
    fireEvent.scroll(list);
    expect(list).toHaveAttribute('data-overflow-left');
    expect(list).toHaveAttribute('data-overflow-right');
    expect(wheel({ deltaMode: WheelEvent.DOM_DELTA_PAGE, deltaY: 2 })).toBe(false);
    expect(list.scrollLeft).toBe(500);
    fireEvent.scroll(list);
    expect(list).not.toHaveAttribute('data-overflow-right');
    expect(wheel({ deltaY: 1 })).toBe(true);
    expect(wheel({ deltaY: -60 })).toBe(false);
    expect(list.scrollLeft).toBe(440);
  });

  it('confines a throwing tool to its own tab and retries without remounting its neighbors', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const notes: Tool = {
      id: 'notes',
      label: 'Notes',
      icon: FileText,
      tone: 'blue',
      entries: [{ section: 'common' }],
      render: () => <input aria-label="Local note" />,
    };
    const faulty: Tool = {
      ...notes,
      id: 'faulty',
      label: 'Report',
      render: () => {
        if (broken) throw new Error('Internal sample failure');
        return <p>Report available</p>;
      },
    };
    render(
      <WorkspaceShell
        title="Test"
        current="thread"
        appearance="inset"
        onMessage={() => {}}
        threads={[{ id: 'thread', name: 'Chat', messages: [] }]}
        tools={[notes, faulty]}
      />
    );
    enter('Message', 'Still here');
    click('Open tools');
    choose('Notes');
    enter('Local note', 'Keep this');
    click('Add tool');
    choose('Report');
    expect(panel().getByRole('alert')).toHaveTextContent('Report');
    expect(panel().queryByText('Internal sample failure')).not.toBeInTheDocument();
    expect(field('Message')).toHaveValue('Still here');
    broken = false;
    choose('Try again');
    expect(panel().getByText('Report available')).toBeVisible();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Notes' }), { button: 0 });
    expect(field('Local note')).toHaveValue('Keep this');
  });
});
