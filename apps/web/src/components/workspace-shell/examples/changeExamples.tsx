import { Diff } from 'lucide-react';
import { ChangeDetails } from '@/components/workspace-shell/cards/ChangeDetails';
import type { Message, Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import type { Sample } from './network';
import type { SampleCopy } from './sample';
import type { Session, Step } from './session';

export function createChangeExamples(sample: Sample, copy: SampleCopy) {
  const { draft, local, updated, localCopy, nextDraft, savedReceipt, updatedReceipt } = sample;

  const draftId = comparisonId(draft);
  const localId = comparisonId(local);
  const updatedId = comparisonId(updated);

  const networkDiscussion: Message[] = [
    { id: 'timeout', author: 'user', text: copy.timeoutQuestion },
    {
      id: 'comparison',
      author: 'assistant',
      text: copy.timeoutAnswer,
      references: [draftId, localId, contentId(localCopy), savedReceipt],
    },
  ];

  const draftUpdate: Message = {
    id: 'updated-draft',
    author: 'assistant',
    text: copy.draftUpdate,
    references: [updatedId, contentId(nextDraft), updatedReceipt],
  };

  function changeTools(session: Session, save?: Pick<Tool, 'id' | 'label'>): Tool[] {
    // Show a saved range once even when several local edits share its basis.
    const result: Tool[] = [];
    const revisions = new Set<number>();
    for (const step of session) {
      const revision = step.saved.version.revision;
      if (!revisions.has(revision)) {
        result.push(changeTool(session, step, step.cumulative));
        revisions.add(revision);
      }
      if (step.pending) result.push(changeTool(session, step, step.pending, save));
    }
    return result;
  }

  function changeTool(
    session: Session,
    step: Step,
    comparison: Step['cumulative'],
    save?: Pick<Tool, 'id' | 'label'>
  ): Tool {
    const [latest] = session;
    const { to } = comparison;
    const isLocal = to.kind === 'local';
    const scope = isLocal ? copy.localDiff : copy.draftDiff;
    const version = to.kind === 'draft' ? to.revision : to.id;
    const historical = step !== latest;
    const behind = latest.saved.version.revision !== step.saved.version.revision;
    const prior = session.find((item) => item.saved.version.revision < step.saved.version.revision);
    const changes = comparison.result.changes;
    return {
      id: comparisonId(comparison),
      label: `${comparison.name} · ${scope}${session.length > 1 ? ' ' + version : ''}`,
      entries: [
        {
          section: historical || isLocal ? 'search' : 'common',
          label: isLocal ? copy.showLocal : copy.viewChanges,
          keywords: [
            comparison.path,
            copy.changeDetails,
            isLocal ? copy.localSearch + version : copy.revisionSearchSpaced + version,
            ...changes.flatMap(({ key, label, before, after }) => [
              comparison.path + '.' + key,
              label,
              before,
              after,
            ]),
          ].join(' '),
        },
      ],
      icon: Diff,
      tone: 'teal',
      render: ({ openTool }) => (
        <ChangeDetails
          comparison={comparison}
          historicalLocal={isLocal && historical}
          newer={
            behind
              ? {
                  label: copy.goToRevision + latest.saved.version.revision,
                  open: () => openTool(comparisonId(latest.cumulative)),
                }
              : undefined
          }
          related={
            isLocal
              ? {
                  note: historical ? undefined : copy.localOnly,
                  links: [
                    {
                      label: copy.showDraftDiff,
                      open: () => openTool(comparisonId(step.cumulative)),
                    },
                    ...(save && !historical
                      ? [{ label: save.label, open: () => openTool(save.id) }]
                      : []),
                  ],
                }
              : step.pending
                ? localLink(step.pending, historical, openTool)
                : prior
                  ? {
                      links: [
                        {
                          label: copy.goToRevision + prior.saved.version.revision,
                          open: () => openTool(comparisonId(prior.cumulative)),
                        },
                      ],
                    }
                  : undefined
          }
        />
      ),
    };
  }

  function localLink(
    pending: Step['cumulative'],
    historical: boolean,
    openTool: (id: string) => void
  ) {
    return {
      note: historical ? undefined : copy.pendingCount(pending.result.changes.length),
      links: [
        {
          label: historical ? copy.pastLocal : copy.viewLocal,
          open: () => openTool(comparisonId(pending)),
        },
      ],
    };
  }

  return { changeTools, networkDiscussion, draftUpdate };
}
