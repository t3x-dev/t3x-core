// @vitest-environment jsdom

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  WorkspaceComposeChat,
  type WorkspaceComposeChatState,
} from '@/components/workspaces/WorkspaceComposeChat';

type ComposeChatState = WorkspaceComposeChatState;

function chatState(overrides: Partial<ComposeChatState> = {}): ComposeChatState {
  return {
    citations: [],
    error: null,
    input: '',
    isLoading: false,
    isThinking: false,
    isStreaming: false,
    messages: [],
    searchQuery: null,
    send: () => undefined,
    setInput: () => undefined,
    stop: () => undefined,
    thinkingContent: '',
    warning: null,
    ...overrides,
  } as ComposeChatState;
}

describe('WorkspaceComposeChat', () => {
  it('keeps the full conversation accessible in the compact discussion variant', () => {
    render(
      <WorkspaceComposeChat
        variant="discussion"
        chat={chatState({
          messages: Array.from({ length: 5 }, (_, index) => ({
            author: 'You',
            role: 'user' as const,
            id: `message-${index}`,
            content: `Evidence message ${index}`,
          })),
        })}
      />
    );
    for (let index = 0; index < 5; index++) {
      expect(screen.getByText(`Evidence message ${index}`)).toBeInTheDocument();
    }
  });

  it('opens Draft changes from a published reply while keeping ordinary replies in Chat', () => {
    const onOpenTurn = vi.fn();
    const records = Object.fromEntries(
      ['first', 'second'].map((id, index) => [
        id,
        {
          activity: { turnId: id, phase: 'complete' as const, operations: [] },
          publication: {
            turnId: id,
            kind: 'published' as const,
            action: {
              actionId: id,
              sequence: index + 1,
              beforeRevision: index,
              afterRevision: index + 1,
              actor: { kind: 'service' as const, id: 'assistant' },
              channel: 'assistant' as const,
              publishedAt: '2026-10-29T00:00:00Z',
              operations: [{ set: { path: 'title', value: id } }],
              reason: 'Rename checklist',
            },
            cards: [{ nodeId: 'checklist', path: 'title', before: 'Original', after: id }],
          },
        },
      ])
    );
    render(
      <WorkspaceComposeChat
        variant="discussion"
        onOpenTurn={onOpenTurn}
        assistantRecords={records}
        chat={chatState({
          messages: ['first', 'discussion', 'second'].map((id) => ({
            id,
            author: 'Assistant',
            role: 'assistant',
            content: id,
          })),
        })}
      />
    );
    const receipts = screen.getAllByRole('button', { name: /This reply/ });
    expect(receipts).toHaveLength(2);
    fireEvent.click(receipts[0]!);
    expect(onOpenTurn).toHaveBeenCalledExactlyOnceWith();
    expect(screen.queryByText('YOps in this Action')).not.toBeInTheDocument();
  });

  it('opens saved Draft changes before the follow-up reply arrives', () => {
    const onOpenTurn = vi.fn();
    const request = {
      author: 'You',
      role: 'user' as const,
      id: 'request',
      content: 'Rename the checklist',
    };
    const props = {
      variant: 'discussion' as const,
      onOpenTurn,
      assistantActivity: { turnId: request.id, phase: 'responding' as const, operations: [] },
      assistantPublication: {
        turnId: request.id,
        kind: 'published' as const,
        action: {
          actionId: 'action',
          sequence: 1,
          beforeRevision: 0,
          afterRevision: 1,
          actor: { kind: 'service' as const, id: 'assistant' },
          channel: 'assistant' as const,
          publishedAt: '2026-10-29T00:00:00Z',
          operations: [{ set: { path: 'title', value: 'Checklist' } }],
          reason: 'Rename checklist',
        },
      },
    };
    const view = render(
      <WorkspaceComposeChat {...props} chat={chatState({ messages: [request] })} />
    );
    expect(screen.getByText('Draft updated')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Proposal.*1 changed path/ }));
    expect(onOpenTurn).toHaveBeenCalledOnce();

    view.rerender(
      <WorkspaceComposeChat
        {...props}
        chat={chatState({
          messages: [
            request,
            {
              author: 'Assistant',
              role: 'assistant',
              id: 'reply',
              content: 'I proposed renaming the checklist.',
            },
          ],
        })}
      />
    );
    expect(
      screen.queryByRole('button', { name: /Proposal.*1 changed path/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /This reply.*1 changed path/ })).toBeInTheDocument();
  });

  it('fills a starting prompt without sending or changing workspace data', () => {
    const setInput = vi.fn();
    const send = vi.fn();
    render(<WorkspaceComposeChat chat={chatState({ setInput, send })} />);
    fireEvent.click(screen.getByRole('button', { name: /Understand this workspace/ }));
    expect(setInput).toHaveBeenCalledWith(
      'Explain the current workspace and the changes it contains.'
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('reports a clipboard failure instead of showing a copied state', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
    });
    try {
      render(
        <WorkspaceComposeChat
          chat={chatState({
            messages: [
              { author: 'Assistant', role: 'assistant', id: 'reply', content: 'A response.' },
            ],
          })}
        />
      );
      fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
      await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Could not copy'));
      expect(screen.queryByRole('button', { name: 'Message copied' })).toBeNull();
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it.each([
    'default',
    'discussion',
  ] as const)('preserves Markdown structure in the %s conversation', async (variant) => {
    render(
      <WorkspaceComposeChat
        variant={variant}
        chat={chatState({
          messages: [
            {
              author: 'Assistant',
              content: [
                '## Source draft',
                '',
                '- Keep the audit trail readable.',
                '- Edit the `title` field.',
                '',
                '```yaml',
                'title: Example',
                '```',
              ].join('\n'),
              id: 'turn-assistant-1',
              role: 'assistant',
            },
          ],
        })}
      />
    );

    await act(() => vi.dynamicImportSettled());
    expect(await screen.findByRole('heading', { name: 'Source draft' })).toBeInTheDocument();
    expect(screen.getByText('Keep the audit trail readable.')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('title', { selector: 'code' })).toBeInTheDocument();
    expect(document.querySelector('pre')).toHaveTextContent('title: Example');
  });

  it('keeps streaming text in one assistant message and shows real stream metadata', async () => {
    render(
      <WorkspaceComposeChat
        chat={chatState({
          isStreaming: true,
          messages: [
            {
              author: 'Assistant',
              content: 'Preparing **structured** source material',
              id: 'conv_1:streaming',
              role: 'assistant',
            },
          ],
          searchQuery: 'workspace evidence',
        })}
      />
    );

    await act(() => vi.dynamicImportSettled());
    // Streaming animation splits words into spans; assert the rendered message text.
    const message = await screen.findByText(
      (_, element) =>
        element?.tagName === 'P' && element.textContent === 'Preparing structured source material'
    );
    expect(message).toHaveTextContent('Preparing structured source material');
    expect(screen.getByText('Searching workspace evidence')).toBeInTheDocument();
  });
});
