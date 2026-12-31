import type { AssistantSchemaSettingsInput } from '@t3x-dev/api-client';
import { useState } from 'react';
import {
  isUndecided,
  type SchemaProposal,
  schemaProposals,
} from '@/domain/schemas/schemaProposals';
import { notifySchemaCandidateUpdated } from '@/utils/schemaCandidateEvents';
import { useAssistantSchemaSettings } from './useAssistantSchemaSettings';

type Settings = AssistantSchemaSettingsInput;

function problem(failure: unknown) {
  if (failure instanceof Error && 'code' in failure && failure.code === 'CONFLICT')
    return 'The draft changed after the chat proposed this. Try again, or decline it and ask the chat for a new one.';
  return failure instanceof Error ? failure.message : 'This change could not be saved.';
}

/** The Schema changes that a person's own chats proposed for one draft, and what they decide. */
export function useSchemaProposals(
  projectId: string,
  workspaceId: string,
  /** Reads again when this changes, such as after a reply that proposes something. */
  refreshKey: string,
  /** The draft has a new version after every decision. */
  onDecided?: () => void
) {
  const { record, error, generate, save } = useAssistantSchemaSettings(
    projectId,
    workspaceId,
    null,
    refreshKey
  );
  const [edits, setEdits] = useState<Record<string, Settings>>({});
  const [working, setWorking] = useState<string>();
  const [failed, setFailed] = useState<{ id: string; message: string }>();
  const [replacing, setReplacing] = useState<SchemaProposal>();

  const proposals = schemaProposals(record);
  const undecided = proposals.filter(isUndecided);
  /** A person's edit keeps its place when the section above it got another name. */
  const settingsOf = ({ card }: SchemaProposal): Settings => {
    const edit = edits[card.settingsId];
    return edit ? { ...edit, nodePath: card.settings.nodePath } : card.settings;
  };

  async function decide(id: string, work: () => Promise<unknown>) {
    if (working) return false;
    setWorking(id);
    setFailed(undefined);
    try {
      await work();
      return true;
    } catch (failure) {
      setFailed({ id, message: problem(failure) });
      return false;
    } finally {
      setWorking(undefined);
      onDecided?.();
    }
  }

  return {
    proposals,
    undecided,
    error,
    working,
    failed,
    settingsOf,
    edited: (id: string) => id in edits,
    edit: (id: string, settings: Settings) => setEdits((all) => ({ ...all, [id]: settings })),
    /** The change that would replace other Schema edits, while the person is asked about it. */
    replacing,
    keepOthers: () => setReplacing(undefined),
    /** False when it was refused, or when the person must answer first. */
    async apply(proposal: SchemaProposal, replace = false) {
      if (proposal.card.studioConflict && !replace) {
        setReplacing(proposal);
        return false;
      }
      setReplacing(undefined);
      return decide(proposal.card.settingsId, () =>
        generate(settingsOf(proposal), replace, proposal.card)
      );
    },
    applyAll: () =>
      decide('all', async () => {
        let current = record;
        for (;;) {
          const next = schemaProposals(current).find(({ state }) => state === 'open');
          if (!next) return;
          const saved = await generate(settingsOf(next), false, next.card);
          if (!saved) return;
          current = saved;
        }
      }),
    decline: ({ card }: SchemaProposal) =>
      decide(card.settingsId, async () => {
        await save(null, card);
        notifySchemaCandidateUpdated(projectId, workspaceId);
      }),
  };
}

export type SchemaProposalsController = ReturnType<typeof useSchemaProposals>;
