// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ComposeAuthoringAssistant } from '@/components/workspaces/ComposeAuthoringAssistant';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
  generation: vi.fn(),
  stop: vi.fn(),
  setInput: vi.fn(),
  refresh: vi.fn(),
  ready: true,
  modelLoading: false,
  selectedModel: 'gpt-5.4',
  changeModel: vi.fn(),
  chatLoading: false,
  streaming: false,
  result: {} as Record<string, unknown>,
}));
beforeEach(() => {
  mocks.ready = true;
  mocks.modelLoading = false;
  mocks.selectedModel = 'gpt-5.4';
  mocks.changeModel.mockClear();
  mocks.chatLoading = false;
  mocks.streaming = false;
  mocks.result = {};
  mocks.send.mockClear();
  mocks.stop.mockClear();
  mocks.setInput.mockClear();
  mocks.refresh.mockClear();
});
vi.mock('@/components/generation/InferenceAvailabilityNotice', () => ({
  InferenceAvailabilityNotice: ({ onRetry }: { onRetry: () => void }) => (
    <div>
      AI unavailable{' '}
      <button onClick={onRetry} type="button">
        Retry AI
      </button>
    </div>
  ),
}));
vi.mock('@/hooks/shared/useChatModelSelection', () => ({
  useChatModelSelection: () => ({
    loading: mocks.modelLoading,
    isSelectionReady: mocks.ready,
    refresh: mocks.refresh,
    selectedProvider: 'openai',
    selectedModel: mocks.selectedModel,
    handleModelChange: mocks.changeModel,
    providers: [{ name: 'openai', models: [{ id: 'gpt-5.4' }, { id: mocks.selectedModel }] }],
  }),
}));
vi.mock('@/hooks/sourceThreads/useSourceThreadGeneration', () => ({
  useSourceThreadGeneration: (options: unknown) => {
    mocks.generation(options);
    return {
      messages: [],
      streamingContent: '',
      input: '天气为晴天',
      setInput: mocks.setInput,
      sendMessage: mocks.send,
      stopGenerating: mocks.stop,
      isLoading: mocks.chatLoading,
      isStreaming: mocks.streaming,
      ...mocks.result,
    };
  },
}));
vi.mock('@/components/generation/GenerationModelSelector', () => ({
  GenerationModelSelector: () => null,
}));

describe('ComposeAuthoringAssistant first message', () => {
  it('inserts a field prompt once without sending or replacing unsent instructions', () => {
    const clear = vi.fn();
    const props = {
      projectId: 'prefill',
      context: { workspaceId: 'draft', workspaceRevision: 1, sourceMaterialIds: [] },
      onPublishCandidate: vi.fn(),
      prefill: '修改 Content prd/title：',
      onPrefillApplied: clear,
    };
    const text = '只预览，不要写入。';
    mocks.result = { input: text };
    const ui = render(<ComposeAuthoringAssistant {...props} />);
    expect(mocks.setInput).toHaveBeenCalledExactlyOnceWith(text + '\n' + props.prefill);
    expect(clear).toHaveBeenCalledOnce();
    mocks.result = { input: text + '\n' + props.prefill + '修正错字' };
    ui.rerender(<ComposeAuthoringAssistant {...props} />);
    expect(mocks.setInput).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('places the Schema confirmation immediately above the message composer', () => {
    render(
      <ComposeAuthoringAssistant
        projectId="schema-card-location"
        context={{ workspaceId: 'schema-ws', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
        beforeComposer={<section aria-label="Schema confirmation">Review and Confirm</section>}
      />
    );
    const card = screen.getByRole('region', { name: 'Schema confirmation' });
    const composer = screen.getByRole('group', { name: 'Message composer' });
    expect(card.nextElementSibling).toBe(composer);
  });
  it('allows sending the first message from a local chat draft', () => {
    const created = vi.fn();
    render(
      <ComposeAuthoringAssistant
        onConversationCreated={created}
        projectId="project-1"
        context={{ workspaceId: 'workspace-1', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
      />
    );
    expect(screen.queryByText('Start workspace conversation')).not.toBeInTheDocument();
    expect(created).not.toHaveBeenCalled();
    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({ onConversationCreated: created })
    );
    const send = screen.getByRole('button', { name: 'Send message' });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });

  it('prepares on first send and sends the original text and files once the draft is ready', () => {
    mocks.send.mockClear();
    const props = {
      projectId: 'fresh-project',
      context: { workspaceId: 'fresh-workspace', workspaceRevision: 0, sourceMaterialIds: [] },

      onPublishCandidate: vi.fn(),
    };
    const preparation = { start: vi.fn(), cancel: vi.fn(), busy: false, importing: false };
    const view = render(<ComposeAuthoringAssistant {...props} draftPreparation={preparation} />);
    const file = new File(['%PDF'], 'brief.pdf', { type: 'application/pdf' });
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { items: [], files: [file], getData: () => '' },
    });
    expect(preparation.start).not.toHaveBeenCalled();
    const send = screen.getByRole('button', { name: 'Send message' });
    fireEvent.click(send);
    fireEvent.click(send);
    expect(preparation.start).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
    view.rerender(
      <ComposeAuthoringAssistant
        {...props}
        draftPreparation={{ ...preparation, error: 'Try again' }}
      />
    );
    expect(send).toBeEnabled();
    expect(screen.getByText('brief.pdf')).toBeVisible();
    fireEvent.click(send);
    view.rerender(
      <ComposeAuthoringAssistant {...props} draftPreparation={{ ...preparation, busy: true }} />
    );
    view.unmount();
    const other = render(<ComposeAuthoringAssistant {...props} draftKey="other" />);
    expect(mocks.send).not.toHaveBeenCalled();
    other.unmount();
    render(<ComposeAuthoringAssistant {...props} />);
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith('天气为晴天', { files: [file] });
  });

  it('cancels a deferred send when the user declines the draft import', () => {
    mocks.send.mockClear();
    const props = {
      projectId: 'legacy-project',
      context: { workspaceId: 'legacy-workspace', workspaceRevision: 1, sourceMaterialIds: [] },

      onPublishCandidate: vi.fn(),
    };
    const preparation = { start: vi.fn(), cancel: vi.fn(), busy: false, importing: false };
    const view = render(<ComposeAuthoringAssistant {...props} draftPreparation={preparation} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    view.rerender(
      <ComposeAuthoringAssistant
        {...props}
        draftPreparation={{ ...preparation, importing: true }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel import' }));
    expect(preparation.cancel).toHaveBeenCalledOnce();
    view.rerender(<ComposeAuthoringAssistant {...props} />);
    expect(mocks.send).not.toHaveBeenCalled();
    expect(screen.getByRole('textbox')).toHaveValue('天气为晴天');
  });

  it('passes the selected conversation title to first-message title generation', () => {
    render(
      <ComposeAuthoringAssistant
        projectId="project-1"
        conversationId="conversation-1"
        title="New conversation"
        context={{ workspaceId: 'workspace-1', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
      />
    );

    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        conversationId: 'conversation-1',
        title: 'New conversation',
      })
    );
  });

  it('only allows the visible chat to update conversation and Schema selection', () => {
    const props = {
      projectId: 'late-callback-project',
      context: { workspaceId: 'ws', workspaceRevision: 1, sourceMaterialIds: [] },
      onConversationChange: vi.fn(),
      onConversationCreated: vi.fn(),
      onSchemaCandidateChange: vi.fn(),

      onPublishCandidate: vi.fn(),
    };
    const view = render(<ComposeAuthoringAssistant key="empty" {...props} />);
    const creating = mocks.generation.mock.lastCall![0];
    view.rerender(<ComposeAuthoringAssistant key="a" conversationId="a" {...props} />);
    const original = mocks.generation.mock.lastCall![0];
    view.rerender(<ComposeAuthoringAssistant key="b" conversationId="b" {...props} />);
    const selected = mocks.generation.mock.lastCall![0];
    act(() => {
      creating.onConversationCreated('created-a');
      creating.workspaceAssistant.onSchemaSettings('created-a');
      original.onConversationMissing('a');
    });
    expect(props.onConversationCreated).toHaveBeenCalledWith('created-a');
    expect(props.onConversationChange).not.toHaveBeenCalled();
    expect(props.onSchemaCandidateChange).not.toHaveBeenCalled();
    act(() => selected.workspaceAssistant.onSchemaSettings());
    expect(props.onSchemaCandidateChange).toHaveBeenCalledExactlyOnceWith('b');
    view.rerender(<ComposeAuthoringAssistant key="a" conversationId="a" {...props} />);
    act(() => mocks.generation.mock.lastCall![0].onConversationMissing('a'));
    expect(props.onConversationChange).toHaveBeenCalledExactlyOnceWith(undefined);
  });
});

describe('ComposeAuthoringAssistant attachments', () => {
  it('edits a failed message with its original attachment without replacing newer input', () => {
    const file = new File(['PDF'], 'too-large.pdf', { type: 'application/pdf' });
    const withdraw = vi.fn(() => ({ text: 'Read my brief', options: { files: [file] } }));
    mocks.result = {
      input: 'A separate draft',
      pendingMessage: { text: 'Read my brief', attachments: [file.name], canWithdraw: true },
      withdrawPendingMessage: withdraw,
    };
    const assistant = () => (
      <ComposeAuthoringAssistant
        projectId="outbox-edit"
        conversationId="existing"
        context={{ workspaceId: 'ws', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
      />
    );
    const view = render(assistant());
    expect(screen.getByRole('textbox')).toHaveValue('A separate draft');
    expect(screen.queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard failed message' })).toBeEnabled();
    mocks.result.input = '';
    view.rerender(assistant());
    fireEvent.click(screen.getByRole('button', { name: 'Edit message' }));
    expect(withdraw).toHaveBeenCalledOnce();
    expect(mocks.setInput).toHaveBeenCalledWith('Read my brief');
    expect(screen.getByRole('textbox')).toHaveFocus();
    mocks.result = { input: 'Read my brief' };
    view.rerender(assistant());
    fireEvent.click(screen.getByRole('button', { name: 'Remove too-large.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(mocks.send).toHaveBeenCalledExactlyOnceWith('Read my brief', undefined);
  });

  it('restores pasted documents and images only in their original chat', async () => {
    const props = {
      projectId: 'attachments-project',
      context: { workspaceId: 'ws', workspaceRevision: 1, sourceMaterialIds: [] },

      onPublishCandidate: vi.fn(),
    };
    const chat = (id: string) => (
      <ComposeAuthoringAssistant key={id} conversationId={id} {...props} />
    );
    const view = render(chat('a'));
    const pdf = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' });
    const image = new File(['png'], 'a.png', { type: 'image/png' });
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { items: [], files: [pdf, image], getData: () => '' },
    });
    view.rerender(chat('b'));
    expect(screen.queryByText('a.pdf')).not.toBeInTheDocument();
    const other = new File(['%PDF'], 'b.pdf', { type: 'application/pdf' });
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { items: [], files: [other], getData: () => '' },
    });
    view.rerender(chat('a'));
    expect(screen.getByText('a.pdf')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Remove image' })).toBeVisible();
    expect(screen.queryByText('b.pdf')).not.toBeInTheDocument();
    view.rerender(chat('b'));
    expect(screen.getByText('b.pdf')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Remove image' })).not.toBeInTheDocument();
  });

  it('sends pasted documents with the message and clears the chips', () => {
    mocks.send.mockClear();
    render(
      <ComposeAuthoringAssistant
        projectId="project-1"
        context={{ workspaceId: 'workspace-1', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
      />
    );
    const pdf = new File(['%PDF-1.7'], 'plan.pdf', { type: 'application/pdf' });
    const legacy = new File(['x'], 'old.doc', { type: 'application/msword' });
    fireEvent.paste(screen.getByRole('textbox'), {
      clipboardData: { items: [], files: [pdf, legacy], getData: () => '' },
    });

    expect(screen.getByText('plan.pdf')).toBeInTheDocument();
    expect(screen.queryByText('old.doc')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(mocks.send).toHaveBeenCalledWith('天气为晴天', { files: [pdf] });
    expect(screen.queryByText('plan.pdf')).not.toBeInTheDocument();
  });
});

describe('ComposeAuthoringAssistant publication recovery', () => {
  it('clears an interrupted save only on a matching refreshed receipt, without a second write', async () => {
    const publish = vi.fn().mockRejectedValue(new TypeError('Disconnected'));
    mocks.result.input = 'Unsent correction';
    const chat = (id?: string) => (
      <ComposeAuthoringAssistant
        projectId="interrupted"
        conversationId="chat"
        context={{ workspaceId: 'ws', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={publish}
        activityActions={
          id
            ? [
                {
                  actionId: 'compose:p',
                  sequence: 1,
                  channel: 'assistant',
                  actor: { kind: 'service', id: 'service:assistant' },
                  publishedAt: '2026-12-14T00:00:00Z',
                  beforeRevision: 0,
                  afterRevision: 1,
                  operations: [],
                  generation: { transitionId: id, preparationDigest: 'digest', preparation: {} },
                },
              ]
            : []
        }
      />
    );
    const view = render(chat());
    const candidate = mocks.generation.mock.lastCall?.[0].workspaceAssistant.onCandidate;
    await act(async () => candidate('p', 'turn'));
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    view.rerender(chat('another'));
    expect(screen.getByRole('alert')).toHaveTextContent('Disconnected');
    view.rerender(chat('p'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled();
    expect(screen.getByRole('textbox')).toHaveValue('Unsent correction');
    expect(publish).toHaveBeenCalledOnce();
  });

  it('restores only an active candidate recorded in the current chat after remounting', async () => {
    const publish = vi.fn(async () => ({ kind: 'no_change' as const }));
    const preview = vi.fn(async () => ({
      canApply: true,
      compositionRevision: 3,
      cards: [],
      warnings: [],
    }));
    const candidates = [
      { transitionId: 'other-chat', status: 'candidate' as const },
      { transitionId: 'old-proposal', status: 'stale' as const },
      { transitionId: 'saved-proposal', status: 'candidate' as const },
    ].map((candidate) => ({ ...candidate, workspaceRevision: 4, createdAt: '2026-12-01' }));
    const chat = (id: string) => (
      <ComposeAuthoringAssistant
        key={id}
        projectId="restore-project"
        conversationId={id}
        context={{ workspaceId: 'restore-workspace', workspaceRevision: 4, sourceMaterialIds: [] }}
        pendingCandidates={candidates}
        onPublishCandidate={publish}
        onPreviewCandidate={preview}
      />
    );
    const view = render(chat('empty'));
    expect(screen.queryByRole('region', { name: 'Draft preview' })).toBeNull();
    expect(preview).not.toHaveBeenCalled();

    mocks.result.messages = [
      {
        id: 'assistant-turn',
        role: 'assistant',
        content: 'Proposed edits',
        rings: {
          workspace_assistant: {
            operations: ['old-proposal', 'saved-proposal'].map((transitionId) => ({
              type: 'operation',
              operationId: transitionId,
              name: 'requestProposal',
              result: {
                status: 'candidate',
                transitionId,
                warnings: [
                  transitionId === 'saved-proposal'
                    ? 'This would overwrite a later edit.'
                    : 'Unrelated preview.',
                ],
              },
            })),
          },
        },
      },
    ];
    view.rerender(chat('saved'));
    await screen.findByText('Draft preview · Content r3');
    const card = within(screen.getByRole('region', { name: 'Draft preview' }));
    expect(card.getByText('This would overwrite a later edit.')).toBeVisible();
    expect(card.queryByText('Unrelated preview.')).toBeNull();
    expect(preview).toHaveBeenCalledExactlyOnceWith('saved-proposal', expect.any(AbortSignal));
    expect(publish).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply to Draft' }));
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      'saved-proposal',
      expect.any(String),
      expect.any(Function)
    );
    expect(screen.queryByRole('region', { name: 'Draft preview' })).toBeNull();
  });

  it('shows the exact Draft preview and waits for Apply before publishing', async () => {
    const publish = vi.fn(async () => ({ kind: 'no_change' as const }));
    const preview = vi.fn(async () => ({
      canApply: true,
      compositionRevision: 3,
      cards: [{ nodeId: 'audience', path: 'prd/audience', before: 'teams', after: 'schools' }],
      warnings: ['Skipped card: invalid evidence'],
    }));
    render(
      <ComposeAuthoringAssistant
        projectId="preview-project"
        context={{ workspaceId: 'preview-workspace', workspaceRevision: 4, sourceMaterialIds: [] }}
        onPublishCandidate={publish}
        onPreviewCandidate={preview}
      />
    );
    const generation = mocks.generation.mock.lastCall?.[0] as {
      workspaceAssistant: {
        onCandidate: (transitionId: string, turnId: string, previewOnly: boolean) => void;
      };
    };
    act(() => generation.workspaceAssistant.onCandidate('candidate-preview', 'turn-preview', true));
    expect(await screen.findByText('prd/audience')).toBeInTheDocument();
    expect(screen.getByText('schools')).toBeInTheDocument();
    expect(screen.getByText('Skipped card: invalid evidence')).toBeInTheDocument();
    expect(publish).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply to Draft' }));
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(
      'candidate-preview',
      expect.any(String),
      expect.any(Function)
    );
  });

  it('retains an offscreen publication failure and reuses its request identity on retry', async () => {
    let rejectPublication!: (error: Error) => void;
    const publication = new Promise<never>((_resolve, reject) => {
      rejectPublication = reject;
    });
    const publish = vi.fn(() => publication);
    const props = {
      projectId: 'project-1',
      conversationId: 'publication-conversation',
      context: {
        workspaceId: 'publication-workspace',
        workspaceRevision: 1,
        sourceMaterialIds: [],
      },
    };
    const first = render(<ComposeAuthoringAssistant {...props} onPublishCandidate={publish} />);
    const generation = mocks.generation.mock.lastCall?.[0] as {
      workspaceAssistant: { onCandidate: (transitionId: string, turnId: string) => void };
    };
    act(() => generation.workspaceAssistant.onCandidate('candidate-1', 'user-turn'));
    expect(publish).toHaveBeenCalledTimes(1);
    const identity = publish.mock.calls[0];
    first.rerender(
      <ComposeAuthoringAssistant
        key="b"
        {...props}
        conversationId="b"
        onPublishCandidate={publish}
      />
    );
    const retry = vi.fn(async () => ({ kind: 'no_change' as const }));
    await act(async () => {
      rejectPublication(new Error('Publication unavailable'));
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry publication' })).not.toBeInTheDocument();
    first.rerender(<ComposeAuthoringAssistant {...props} onPublishCandidate={retry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Publication unavailable');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Retry publication' }));
    });
    expect(retry).toHaveBeenCalledExactlyOnceWith(...identity!.slice(0, 2), expect.any(Function));
    expect(screen.queryByRole('button', { name: 'Retry publication' })).not.toBeInTheDocument();
  });
});

describe('ComposeAuthoringAssistant proposal mode', () => {
  afterEach(() => {
    localStorage.clear();
  });

  function renderAssistant(workspaceId: string) {
    return render(
      <ComposeAuthoringAssistant
        projectId="project-1"
        context={{ workspaceId, workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
      />
    );
  }

  it('defaults to guided and sends the selected mode with the assistant context', () => {
    renderAssistant('workspace-1');

    expect(screen.getByRole('combobox', { name: 'Proposal mode' })).toHaveValue('guided');
    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        workspaceAssistant: expect.objectContaining({ posture: 'guided' }),
      })
    );

    fireEvent.change(screen.getByRole('combobox', { name: 'Proposal mode' }), {
      target: { value: 'source_only' },
    });

    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        workspaceAssistant: expect.objectContaining({ posture: 'source_only' }),
      })
    );
  });

  it('remembers the mode per Workspace', async () => {
    const first = renderAssistant('workspace-1');
    fireEvent.change(screen.getByRole('combobox', { name: 'Proposal mode' }), {
      target: { value: 'recommend' },
    });
    first.unmount();

    const again = renderAssistant('workspace-1');
    expect(await screen.findByRole('combobox', { name: 'Proposal mode' })).toHaveValue('recommend');
    again.unmount();

    renderAssistant('workspace-2');
    expect(screen.getByRole('combobox', { name: 'Proposal mode' })).toHaveValue('guided');
  });

  it('blocks card generation and shows a hint while ungrouped manual cards remain', () => {
    render(
      <ComposeAuthoringAssistant
        allowProposal={false}
        projectId="project-1"
        context={{ workspaceId: 'workspace-1', workspaceRevision: 1, sourceMaterialIds: [] }}
        onPublishCandidate={vi.fn()}
        proposalBlockedHint="Save every ungrouped manual card as a P before asking the assistant to add cards."
      />
    );
    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({
        workspaceAssistant: expect.objectContaining({ allowProposal: false }),
      })
    );
    expect(
      screen.getByText(
        'Save every ungrouped manual card as a P before asking the assistant to add cards.'
      )
    ).toBeInTheDocument();
  });
});

describe('Compose input feedback', () => {
  const props = {
    projectId: 'feedback-project',
    context: { workspaceId: 'feedback-workspace', workspaceRevision: 1, sourceMaterialIds: [] },

    onPublishCandidate: vi.fn(),
  };
  it.each([
    'gpt-6.3-astra',
    'gpt-5.4-mini',
  ])('keeps the shared selection %s when revisiting Compose', (model) => {
    mocks.selectedModel = model;
    mocks.modelLoading = true;
    const first = render(<ComposeAuthoringAssistant {...props} />);
    mocks.modelLoading = false;
    first.rerender(<ComposeAuthoringAssistant {...props} />);
    first.unmount();
    render(<ComposeAuthoringAssistant {...props} />);
    expect(mocks.changeModel).not.toHaveBeenCalled();
    expect(mocks.generation).toHaveBeenLastCalledWith(
      expect.objectContaining({ provider: 'openai', model })
    );
  });

  it('keeps input available without a model, blocks send, and offers the existing retry', () => {
    mocks.ready = false;
    render(
      <ComposeAuthoringAssistant
        {...props}
        sourcesControl={<button type="button">Add source</button>}
      />
    );
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add source' })).toBeEnabled();
    expect(screen.getByText('You can keep writing or add sources.')).toBeVisible();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep this draft text' } });
    expect(mocks.setInput).toHaveBeenCalledWith('Keep this draft text');
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry AI' }));
    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
  it('preserves Shift+Enter and IME Enter and displays sending and streaming states', () => {
    const rendered = render(<ComposeAuthoringAssistant {...props} />);
    const input = screen.getByRole('textbox');
    expect(input).toHaveAttribute('rows', '2');
    const shortcuts = screen.getByText('Enter to send · Shift+Enter for a new line');
    const help = screen.getByLabelText('Composer help');
    expect(shortcuts).not.toBeVisible();
    fireEvent.click(help);
    expect(shortcuts).toBeVisible();
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(mocks.send).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(mocks.send).toHaveBeenCalledOnce();
    mocks.chatLoading = true;
    rendered.rerender(<ComposeAuthoringAssistant {...props} />);
    expect(screen.getByText('Sending…')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();
    mocks.streaming = true;
    rendered.rerender(<ComposeAuthoringAssistant {...props} />);
    expect(screen.getByText('Generating…')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Stop generating' }));
    expect(mocks.stop).toHaveBeenCalledOnce();
  });
});

it('pins the proposal diff and permits only one application even with repeated delivery', async () => {
  const open = vi.fn();
  let finish!: () => void;
  const publish = vi.fn(
    () =>
      new Promise<{ kind: 'no_change'; workspaceRevision: number; compositionRevision: number }>(
        (resolve) => {
          finish = () =>
            resolve({ kind: 'no_change', workspaceRevision: 2, compositionRevision: 1 });
        }
      )
  );
  const data = {
    workspaceRevision: 2,
    compositionRevision: 1,
    canApply: true,
    cards: [{ path: 'timeout', nodeId: 'n', before: 30, after: 60 }],
    warnings: [],
  };
  const preview = vi.fn(async () => data);
  render(
    <ComposeAuthoringAssistant
      projectId="pin"
      conversationId="chat"
      context={{ workspaceId: 'w', workspaceRevision: 2, sourceMaterialIds: [] }}
      onOpenTurn={open}
      onPublishCandidate={publish}
      onPreviewCandidate={preview}
    />
  );
  const candidate = mocks.generation.mock.lastCall?.[0].workspaceAssistant.onCandidate;
  act(() => candidate('preview', 'turn', true));
  const diff = await screen.findByRole('button', { name: 'View diff' });
  fireEvent.click(diff);
  expect(open).toHaveBeenCalledWith(
    { kind: 'candidate', transitionId: 'preview', preview: data },
    diff
  );
  expect(publish).not.toHaveBeenCalled();
  const apply = screen.getByRole('button', { name: 'Apply to Draft' });
  act(() => {
    apply.click();
    apply.click();
    candidate('preview', 'turn', false);
  });
  expect(publish).toHaveBeenCalledOnce();
  await act(async () => finish());
  act(() => candidate('preview', 'turn', false));
  expect(publish).toHaveBeenCalledOnce();
});

it('identifies a text-only reply even when its prose claims success', () => {
  const publish = vi.fn();
  mocks.result.messages = [
    {
      id: 'unverified',
      role: 'assistant',
      content: '已保存到草稿。',
      rings: { workspace_assistant: { operations: [] } },
    },
  ];
  render(
    <ComposeAuthoringAssistant
      projectId="unverified"
      conversationId="chat"
      context={{ workspaceId: 'w', workspaceRevision: 1, sourceMaterialIds: [] }}
      onPublishCandidate={publish}
    />
  );
  expect(screen.getByText('Reply only · No Draft changes')).toBeVisible();
  expect(screen.queryByText('Draft updated')).toBeNull();
  expect(screen.queryByRole('region', { name: 'Draft preview' })).toBeNull();
  expect(publish).not.toHaveBeenCalled();
});

it('keeps a blocked proposal visible in history without a save or apply control', () => {
  const publish = vi.fn();
  mocks.result.messages = [
    {
      id: 'limited',
      role: 'assistant',
      content: 'Please choose the field again.',
      rings: {
        workspace_assistant: {
          operations: [
            {
              type: 'operation',
              operationId: 'op',
              name: 'requestProposal',
              status: 'completed',
              result: { kind: 'content', status: 'blocked', message: 'No candidate was saved.' },
            },
          ],
        },
      },
    },
  ];
  render(
    <ComposeAuthoringAssistant
      projectId="blocked"
      conversationId="chat"
      context={{ workspaceId: 'w', workspaceRevision: 1, sourceMaterialIds: [] }}
      onPublishCandidate={publish}
    />
  );
  expect(screen.getByText('Proposal blocked')).toBeVisible();
  expect(screen.queryByText('Draft updated')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Apply to Draft' })).toBeNull();
  expect(publish).not.toHaveBeenCalled();
});

it('does not enable a read-only or outdated preview and refuses to restore it after a follow-up', async () => {
  const publish = vi.fn();
  const preview = vi.fn(async () => ({
    workspaceRevision: 2,
    compositionRevision: 1,
    canApply: false,
    cards: [],
    warnings: [],
  }));
  const message = {
    id: 'turn',
    role: 'assistant',
    content: 'Preview',
    rings: {
      workspace_assistant: {
        operations: [
          {
            type: 'operation',
            operationId: 'op',
            name: 'requestProposal',
            result: { transitionId: 'preview' },
          },
        ],
      },
    },
  };
  mocks.result.messages = [message];
  const ui = (revision: number) => (
    <ComposeAuthoringAssistant
      projectId="older"
      conversationId="chat"
      context={{ workspaceId: 'w', workspaceRevision: revision, sourceMaterialIds: [] }}
      pendingCandidates={[
        {
          transitionId: 'preview',
          status: 'candidate',
          workspaceRevision: 2,
          createdAt: '2026-12-14',
        },
      ]}
      onPublishCandidate={publish}
      onPreviewCandidate={preview}
    />
  );
  const view = render(ui(2));
  expect(await screen.findByText(/Edit access is required/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Apply to Draft' })).toBeNull();
  view.rerender(ui(3));
  expect(screen.queryByRole('region', { name: 'Draft preview' })).toBeNull();
  mocks.result.messages = [message, { id: 'next', role: 'user', content: 'Do something else.' }];
  view.rerender(ui(2));
  expect(preview).toHaveBeenCalledOnce();
  expect(publish).not.toHaveBeenCalled();
});
