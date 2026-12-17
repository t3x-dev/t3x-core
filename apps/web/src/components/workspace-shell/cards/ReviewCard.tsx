import { ArrowUpRight, CheckCircle2, ChevronDown, ClipboardCheck, LockKeyhole } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import type { FieldChange } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot, ContentVersion } from '@/domain/workspace-shell/content';
import { CardDecision, DecisionStart } from '../CardDecision';
import { ToolCard } from '../ToolCard';
import { ChangeFields } from './ChangeDetails';
import diff from './ChangeDetails.module.css';
import local from './LocalChanges.module.css';
import styles from './ReviewCard.module.css';
import { useLocalChangeFeedback } from './useLocalChangeFeedback';

interface Pending {
  basis: string;
  copy: string;
  fields: readonly string[];
  onSave: () => void;
  onDiscard: () => void;
}

interface ReviewCardProps {
  subject: ContentSnapshot & { version: Extract<ContentVersion, { kind: 'draft' | 'review' }> };
  baseline: string;
  changes: readonly FieldChange[];
  confirmed: boolean;
  newer?: { revision: number; load: () => void };
  unapplied: boolean;
  pending?: Pending;
  onEdit: () => void;
  onView: () => void;
  onActivity: () => void;
  onProceed: () => void;
  onBack: () => void;
  preparedId?: string;
}

function PendingChoice({
  pending,
  revision,
  discard,
}: {
  pending: Pending;
  revision: number;
  discard: () => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!choosing && restore.current) {
      start.current?.focus({ preventScroll: true });
      restore.current = false;
    }
  }, [choosing]);
  if (!choosing) {
    return <DecisionStart ref={start} label="处理本地修改" onStart={() => setChoosing(true)} />;
  }
  return (
    <CardDecision
      title={`副本 ${pending.copy} · ${pending.fields.length} 项未保存`}
      description={`${pending.fields.join('、')}。放弃会将这些字段恢复到工作区修订 ${revision}，已保存的草稿不变。`}
      back={{
        label: '取消',
        run: () => {
          restore.current = true;
          setChoosing(false);
        },
      }}
      confirm={{
        label: '选择保存',
        run: () => {
          setChoosing(false);
          pending.onSave();
        },
      }}
      discard={{ label: '放弃本地修改', run: discard }}
    />
  );
}

export function ReviewCard(props: ReviewCardProps) {
  const {
    subject,
    baseline,
    changes,
    confirmed,
    newer,
    unapplied,
    pending,
    onEdit,
    onView,
    onActivity,
    onProceed,
    onBack,
    preparedId,
  } = props;
  const { reading, feedback, run } = useLocalChangeFeedback();
  const { version } = subject;
  const fixed = version.kind === 'review';
  const notice = newer
    ? `草稿已更新到工作区修订 ${newer.revision}，载入后请重新核对。`
    : confirmed
      ? undefined
      : unapplied
        ? '编辑卡里还有未应用的输入，请先处理。'
        : pending
          ? `另有 ${pending.fields.length} 项本地修改未保存（${pending.fields.join('、')}）。`
          : undefined;

  function action() {
    if (newer)
      return (
        <button className={local.primary} type="button" onClick={() => run(newer.load)}>
          载入修订 {newer.revision}
        </button>
      );
    if (confirmed) return null;
    if (unapplied)
      return (
        <button className={local.primary} type="button" onClick={onEdit}>
          返回编辑
        </button>
      );
    if (pending)
      return (
        <PendingChoice
          key={pending.basis}
          pending={pending}
          revision={version.revision}
          discard={() => run(pending.onDiscard)}
        />
      );
    if (!changes.length) return null;
    if (fixed) {
      return (
        <CardDecision
          title={`${subject.name} · 快照 ${version.id}`}
          description={`工作区修订 ${version.revision} · ${changes.length} 个字段。确认仅在本页生成模拟回执。`}
          back={{ label: '返回核对', run: () => run(onBack) }}
          confirm={{ label: `确认模拟提交 ${version.id}`, run: () => run(onProceed) }}
          focusBack={false}
        />
      );
    }
    return (
      <div className={local.actions}>
        <span>
          修订 {version.revision} · {changes.length} 个字段
        </span>
        <DecisionStart
          label={preparedId ? `查看固定版 ${preparedId}` : '准备审阅'}
          onStart={() => run(onProceed)}
        />
      </div>
    );
  }

  return (
    <ToolCard action={action()}>
      <div ref={reading} className={`${diff.reading} ${styles.body}`}>
        <div>
          <header className={styles.heading}>
            <h2>
              <ClipboardCheck size={21} data-tone="purple" />
              审阅与提交
            </h2>
            <span>{confirmed ? '已完成' : fixed ? '2 / 2　确认固定版本' : '1 / 2　核对范围'}</span>
            <details>
              <summary>
                {subject.name} · {subject.path}
                <ChevronDown size={15} />
              </summary>
              <p>
                {subject.project} / {subject.branch} / {subject.workspace}
              </p>
              <p>对象标识 {subject.objectId}</p>
            </details>
          </header>
          <output className={styles.scope} ref={feedback} tabIndex={-1} data-fixed={fixed}>
            <span className={styles.identity}>
              <strong>
                {confirmed ? (
                  <CheckCircle2 size={17} data-tone="teal" />
                ) : fixed ? (
                  <LockKeyhole size={16} data-tone="purple" />
                ) : null}
                {fixed ? (confirmed ? '已确认 ' : '固定审阅 ') + version.id : '已保存草稿'}
              </strong>
              <span>工作区修订 {version.revision}</span>
            </span>
            <span className={styles.hint}>
              基线提交 {baseline} ·{' '}
              {confirmed
                ? '模拟提交只记录在本页，版本历史保持原样。'
                : fixed
                  ? '仅在本页模拟确认，不会写入分支。'
                  : preparedId
                    ? `已保留固定审阅 ${preparedId}，尚未确认。`
                    : '准备审阅会固定这份模拟草稿。'}
            </span>
          </output>
          {notice && (
            <p className={styles.notice} aria-live="polite">
              {notice}
            </p>
          )}
          {changes.length ? (
            <ChangeFields key={version.revision} changes={changes} path={subject.path} />
          ) : (
            <p>与基线相比没有变更。</p>
          )}
          <div className={local.links}>
            <button type="button" onClick={onView}>
              {fixed ? '查看快照' : '查看草稿'}
              <ArrowUpRight size={14} />
            </button>
            <button type="button" onClick={onActivity}>
              操作记录
              <ArrowUpRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </ToolCard>
  );
}
