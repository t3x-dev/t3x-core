// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SampleWorkspace from '@/components/project/RepositoryWorkspaceSample';
import type { Tool } from '@/components/workspace-shell/shell';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount() {
  return render(<SampleWorkspace projectId="project-1" name="Flight notes" exit={vi.fn()} />);
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const panel = () => within(screen.getByRole('tabpanel'));
const field = (name: string) => screen.getByRole('textbox', { name });
const enter = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const choose = (name: string) => fireEvent.click(panel().getByRole('button', { name }));

describe('Repository Workspace Shell', () => {
  it('starts in English with local conversations and retains text across tool and layout changes', () => {
    mount();
    const shell = screen.getByRole('region', { name: 'Workspace' });
    expect(shell).toHaveAttribute('data-appearance', 'cards');
    expect(screen.queryByRole('button', { name: 'Appearance' })).toBeNull();
    expect(shell).toHaveAttribute('data-space', 'chat');
    expect(shell).toHaveTextContent('Sample data');
    expect(shell).toHaveTextContent('Local preview');
    enter('Message', 'Unsent note');
    click('Open conversations');
    expect(screen.getByRole('region', { name: 'Flight notes' })).toBeVisible();
    click('New chat');
    enter('Message', 'Second conversation');
    click('Send preview message');
    expect(screen.getByRole('log', { name: 'Second conversation' })).toHaveTextContent(
      'Second conversation'
    );
    click('Network settings');
    expect(field('Message')).toHaveValue('Unsent note');
    click('Close conversations');
    click('Open tools');
    const directory = panel();
    for (const name of [
      'Browse content',
      'Edit content',
      'View changes',
      'Version history',
      'Activity',
      'Review and submit',
      'Save changes',
      'Appearance',
    ]) {
      expect(directory.getByText(name)).toBeVisible();
    }
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    choose('Edit content');
    enter('Timeout', '120');
    click('Add tool');
    choose('Appearance');
    fireEvent.click(screen.getByRole('radio', { name: 'Right panel' }));
    expect(shell).toHaveAttribute('data-appearance', 'inset');
    click('Close Appearance');
    choose('Discard preview and close');
    expect(shell).toHaveAttribute('data-appearance', 'cards');
    expect(field('Timeout')).toHaveValue('120');
    click('Close Edit content');
    choose('Keep editing');
    expect(field('Timeout')).toHaveValue('120');
    expect(field('Message')).toHaveValue('Unsent note');
  });

  it('keeps separate comparison targets, opens versions from search and keeps the YAML label', () => {
    mount();
    const draft = 'Network settings · Draft changes';
    const local = 'Network settings · Local changes';
    click(draft);
    click(local);
    click(draft);
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('tab', { name: draft })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: local })).toHaveAttribute('aria-selected', 'false');
    click('Add tool');
    fireEvent.change(panel().getByRole('searchbox'), { target: { value: 'version history' } });
    choose('Version history');
    choose('View commit A');
    choose('YAML');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('timeoutSeconds: 30');
  });

  it('lists open versions in tab order and moves focus to the selected tab without replacing it', async () => {
    mount();
    const draft = 'Network settings · Draft changes';
    const local = 'Network settings · Local changes';
    click(draft);
    click(local);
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

  it('keeps edits, review receipts and messages local to a single mount', () => {
    const requests = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Unexpected transport'));
    const view = mount();
    enter('Message', 'Local only');
    click('Send preview message');
    click('Open tools');
    choose('Edit content');
    enter('Timeout', '120');
    choose('Apply to working copy');
    choose('Choose changes');
    fireEvent.click(panel().getByRole('checkbox', { name: 'Timeout' }));
    choose('Save selected changes');
    choose('Review and submit');
    choose('Prepare review');
    choose('Back to scope');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Snapshot S2 is awaiting confirmation.');
    choose('View snapshot S2');
    choose('Confirm simulated commit S2');
    expect(screen.getByRole('tabpanel')).toHaveTextContent('Version history is unchanged.');
    view.unmount();
    mount();
    expect(screen.queryByText('Local only')).not.toBeInTheDocument();
    click('Open tools');
    choose('Edit content');
    expect(field('Timeout')).toHaveValue('90');
    expect(requests).not.toHaveBeenCalled();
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
