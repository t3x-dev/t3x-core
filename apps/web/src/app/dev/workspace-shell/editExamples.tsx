import { PencilLine, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ContentEditor } from '@/components/workspace-shell/cards/ContentEditor';
import { SaveChanges } from '@/components/workspace-shell/cards/SaveChanges';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { contentId } from '@/domain/workspace-shell/content';
import { receiptId } from './network';
import { reviewTool } from './reviewExamples';
import {
  applyInput,
  changedValues,
  type Edits,
  exampleUpdate,
  initialSession,
  inspectEdits,
  type Session,
  saveSelected,
} from './session';

export function useExampleSession() {
  const [session, setSession] = useState<Session>(initialSession);
  const [edits, setEdits] = useState<Edits>({});
  const [current] = session;
  const { work, saved, pending } = current;
  const { fields, dirty, invalid } = inspectEdits(current, edits);
  const protect = dirty || (current.kind !== 'start' && !!pending);

  useEffect(() => {
    if (!protect) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [protect]);

  function apply() {
    if (!dirty || invalid) return;
    setSession((previous) => applyInput(previous, edits));
    setEdits({});
  }

  const editor: Tool = {
    id: 'network-editor',
    label: '编辑内容',
    icon: PencilLine,
    tone: 'blue',
    entries: [
      {
        section: 'common',
        keywords: [
          work.name,
          work.path,
          '工作副本',
          ...fields.map(({ key }) => work.fields[key].label),
        ].join(' '),
      },
    ],
    closePrompt: () =>
      dirty
        ? {
            description: invalid
              ? '输入有误。放弃只会清除未应用的输入。'
              : '应用会更新工作副本，草稿保持原值。',
            keepLabel: '继续编辑',
            discardLabel: '放弃输入并关闭',
            onDiscard: () => setEdits({}),
            confirm: { label: '应用并关闭', disabled: invalid, onConfirm: apply },
          }
        : undefined,
    render: ({ openTool }) => (
      <ContentEditor
        work={work}
        saved={saved}
        revision={saved.version.revision}
        fields={fields.map((field) => ({
          ...field,
          onInput: (value: string) => setEdits((before) => ({ ...before, [field.key]: value })),
        }))}
        applied={current.kind === 'edit'}
        onApply={apply}
        onBrowse={() => openTool(contentId(work))}
        onCompare={pending ? () => openTool(comparisonId(pending)) : undefined}
        onChoose={pending ? () => openTool(save.id) : undefined}
      />
    ),
  };
  const basis = pending ? comparisonId(pending) : contentId(work);
  const lastWork = session.find((step) => !('snapshot' in step));
  const save: Tool = {
    id: 'network-save',
    label: '保存修改',
    icon: Save,
    tone: 'blue',
    entries: pending
      ? [
          {
            section: 'current',
            keywords: [
              work.name,
              work.path,
              '本地修改 草稿 选择保存',
              ...pending.result.changes.map((item) => item.label),
            ].join(' '),
          },
        ]
      : [],
    render: ({ openTool }) => (
      <SaveChanges
        work={work}
        revision={saved.version.revision}
        basis={basis}
        changes={pending?.result.changes ?? []}
        unapplied={dirty}
        result={
          lastWork?.kind === 'save'
            ? {
                fields: changedValues(lastWork.delta),
                onDelta: () => openTool(comparisonId(lastWork.delta)),
                onReceipt: () => openTool(receiptId(saved)),
              }
            : undefined
        }
        onBrowse={() => openTool(contentId(saved))}
        onEdit={() => openTool(editor.id)}
        onReview={() => openTool(review.id)}
        onSave={(keys) => setSession((previous) => saveSelected(previous, basis, keys))}
      />
    ),
  };
  const review: Tool = reviewTool(session, dirty, setSession, editor.id, save.id);
  return {
    editor,
    review,
    save,
    session,
    simulate:
      current.kind === 'start' && !dirty
        ? () => {
            setEdits({});
            setSession(exampleUpdate);
          }
        : undefined,
  };
}
