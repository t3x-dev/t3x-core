export type SourceTextAction = 'add' | 'edit' | 'delete';
export type SourceTextTurnRole = 'user' | 'assistant' | 'system' | 'tool';

export interface SourceTextDraftSpan {
  id: string;
  action: SourceTextAction;
  start: number;
  end: number;
  text: string;
  originalText: string;
}

export interface SourceTextDraft {
  revisionId?: string;
  status?: 'saved' | 'patched' | 'no_patch' | 'patch_failed' | 'synced' | 'discarded';
  baseContentHash?: string;
  turnHash: string;
  turnRole: SourceTextTurnRole;
  baseContent: string;
  content: string;
  spans: SourceTextDraftSpan[];
  updatedAt: string;
}

export type SourceTextDraftsByTurn = Record<string, SourceTextDraft>;
