// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FileText } from 'lucide-react';
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openIn, resolveTool, type Tool } from '@/components/workspace-shell/shell';
import { ToolCard } from '@/components/workspace-shell/ToolCard';
import {
  WorkspaceShell,
  type WorkspaceShellHandle,
} from '@/components/workspace-shell/WorkspaceShell';
import { rememberPanel } from '@/hooks/workspaces/workspacePanel';

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function tool(id: string, label: string, next?: string, extra: Partial<Tool> = {}): Tool {
  return {
    id,
    label,
    icon: FileText,
    tone: 'blue',
    render: ({ openTool }) => (
      <ToolCard title={label}>
        <input aria-label={label + ' note'} />
        {next && (
          <button type="button" onClick={() => openTool(next)}>
            Open {next}
          </button>
        )}
      </ToolCard>
    ),
    ...extra,
  };
}

const plan = tool('plan', 'Plan', 'hotel');
const hotel = tool('hotel', 'Hotel', 'price');
const price = tool('price', 'Price', 'plan');
const draft = tool('draft', 'Draft', undefined, { hold: true });

function mount({ tools = [plan, hotel, price, draft], session = false } = {}) {
  const shell = createRef<WorkspaceShellHandle>();
  render(
    <WorkspaceShell
      ref={shell}
      name="Trip"
      tools={tools}
      session={session ? { key: 'trip', restoreRead: () => undefined } : undefined}
      draft={{
        id: 'draft',
        count: 3,
        open: () => shell.current?.openEntry(draft),
      }}
      renderConversation={({ inputRef, open, visibleTool }) => (
        <>
          <textarea aria-label="Message" ref={inputRef} />
          {[plan, hotel].map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={visibleTool === item.id || undefined}
              onClick={(event) => open(item, event.currentTarget)}
            >
              {item.label} card
            </button>
          ))}
        </>
      )}
    />
  );
  return shell;
}

const button = (name: string) => screen.getByRole('button', { name });
const click = (name: string) => fireEvent.click(button(name));
const title = () => screen.getByRole('heading', { level: 2 });
const panel = () => screen.queryByRole('region', { name: 'Panel' });

function width(value: number) {
  vi.stubGlobal(
    'ResizeObserver',
    class extends ResizeObserver {
      constructor(private notify: ResizeObserverCallback) {
        super(notify);
      }
      observe(target: Element) {
        if (target.getAttribute('aria-label') === 'Workspace')
          this.notify([{ target, contentRect: { width: value } } as ResizeObserverEntry], this);
      }
    }
  );
}

describe('Repository Workspace Shell', () => {
  it('starts closed and shows one thing, named and marked as its card is', () => {
    mount();
    expect(panel()).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
    click('Plan card');
    expect(title()).toHaveTextContent('Plan');
    expect(title()).toHaveFocus();
    expect(button('Plan card')).toHaveAttribute('aria-current', 'true');
    click('Hotel card');
    expect(title()).toHaveTextContent('Hotel');
    expect(button('Plan card')).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
    click('Close panel');
    expect(panel()).toBeNull();
    expect(button('Hotel card')).toHaveFocus();
  });

  it('offers Back only after going deeper in the panel, and keeps what was typed', () => {
    mount();
    click('Plan card');
    fireEvent.change(screen.getByLabelText('Plan note'), { target: { value: 'Keep' } });
    click('Open hotel');
    expect(title()).toHaveTextContent('Hotel');
    // The card that was pressed stays marked while the panel is inside it.
    expect(button('Plan card')).toHaveAttribute('aria-current', 'true');
    click('Open price');
    click('Back to Hotel');
    expect(title()).toHaveFocus();
    click('Back to Plan');
    expect(screen.getByLabelText('Plan note')).toHaveValue('Keep');
    expect(screen.queryByRole('button', { name: /^Back/ })).toBeNull();
  });

  it('counts the changes on Draft and returns there when its panel closes', () => {
    mount();
    click('Draft · 3 changes');
    expect(title()).toHaveTextContent('Draft');
    expect(button('Draft · 3 changes')).toHaveAttribute('aria-current', 'true');
    click('Close panel');
    expect(button('Draft · 3 changes')).toHaveFocus();
  });

  it('shows an offered result only in an open panel that nobody is using', () => {
    const shell = mount();
    const offer = () => act(() => shell.current?.offerTool(hotel));
    offer();
    expect(panel()).toBeNull();
    click('Draft · 3 changes');
    screen.getByLabelText('Message').focus();
    offer();
    expect(title()).toHaveTextContent('Draft');
    click('Plan card');
    offer();
    expect(title()).toHaveTextContent('Plan');
    screen.getByLabelText('Message').focus();
    offer();
    expect(title()).toHaveTextContent('Hotel');
    expect(screen.getByLabelText('Message')).toHaveFocus();
  });

  it('leaves the chat alone on a narrow screen until something is pressed', () => {
    width(390);
    const shell = mount();
    const workspace = screen.getByRole('region', { name: 'Workspace' });
    expect(workspace).toHaveAttribute('data-panel', 'closed');
    click('Plan card');
    expect(workspace).toHaveAttribute('data-side', 'panel');
    expect(screen.queryByRole('separator')).toBeNull();
    act(() => shell.current?.showConversation());
    act(() => shell.current?.offerTool(hotel));
    expect(title()).toHaveTextContent('Plan');
    expect(workspace).toHaveAttribute('data-side', 'chat');
  });

  it('reopens where the person was, and says when that is gone', () => {
    mount({ session: true });
    click('Plan card');
    click('Open hotel');
    cleanup();
    mount({ session: true });
    expect(title()).toHaveTextContent('Hotel');
    expect(title()).not.toHaveFocus();
    click('Back to Plan');
    cleanup();
    rememberPanel('trip', ['gone']);
    mount({ session: true });
    expect(panel()).toHaveTextContent('The original object or version is unavailable.');
  });

  it('keeps a failure inside the panel and loads it again on request', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let broken = true;
    const report = tool('report', 'Report', undefined, {
      render: () => {
        if (broken) throw new Error('Internal sample failure');
        return <p>Report available</p>;
      },
    });
    const shell = mount({ tools: [plan, report] });
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Still here' } });
    act(() => shell.current?.openTool('report'));
    expect(title()).toHaveTextContent('Report');
    expect(screen.getByRole('alert')).toHaveTextContent('This couldn’t load.');
    expect(screen.queryByText('Internal sample failure')).toBeNull();
    expect(button('Close panel')).toBeVisible();
    broken = false;
    click('Try again');
    expect(screen.getByText('Report available')).toBeVisible();
    expect(screen.getByLabelText('Message')).toHaveValue('Still here');
  });

  it('keeps work in progress loaded while something else is showing', () => {
    function Counter() {
      const [count, setCount] = useState(0);
      return (
        <button type="button" onClick={() => setCount(count + 1)}>
          Pressed {count}
        </button>
      );
    }
    const work = tool('work', 'Work', undefined, { keep: true, render: () => <Counter /> });
    const shell = mount({ tools: [plan, work] });
    act(() => shell.current?.openTool('work'));
    click('Pressed 0');
    click('Plan card');
    expect(screen.queryByRole('button', { name: 'Pressed 1' })).toBeNull();
    act(() => shell.current?.openTool('work'));
    expect(button('Pressed 1')).toBeVisible();
  });
});

describe('panel navigation', () => {
  it('starts again from the chat, and never holds the same thing twice', () => {
    const at = (...stack: string[]) => ({ stack, side: 'panel' as const });
    expect(openIn(at('a', 'b'), 'c', false)).toEqual(at('c'));
    expect(openIn(at('a', 'b'), 'c', true)).toEqual(at('a', 'b', 'c'));
    expect(openIn(at('a', 'b', 'c'), 'b', true)).toEqual(at('a', 'b'));
  });

  it('resolves an older name only when it is clear which one it means', () => {
    const named = { ...plan, aliases: ['old'] };
    expect(resolveTool([named, hotel], 'old')).toBe(named);
    expect(resolveTool([named, { ...hotel, aliases: ['old'] }], 'old')).toBeUndefined();
  });
});
