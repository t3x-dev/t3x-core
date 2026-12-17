// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RepositoryWorkspaceShell from '@/components/project/RepositoryWorkspaceShell';
import type { Tool } from '@/components/workspace-shell/shell';
import { WorkspaceShell } from '@/components/workspace-shell/WorkspaceShell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function mount() {
  return render(<RepositoryWorkspaceShell projectId="project-1" name="Flight notes" />);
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
    expect(shell.closest('[lang]')).toHaveAttribute('lang', 'en');
    expect(shell).toHaveAttribute('data-appearance', 'inset');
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
    click('Appearance');
    fireEvent.click(screen.getByRole('radio', { name: 'Two cards' }));
    expect(shell).toHaveAttribute('data-appearance', 'cards');
    click('Close Appearance');
    choose('Discard preview and close');
    expect(shell).toHaveAttribute('data-appearance', 'inset');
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
