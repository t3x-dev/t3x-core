import { ArrowUpRight, CheckCircle2, ChevronDown, ClipboardCheck, LockKeyhole } from 'lucide-react';
import { useRef } from 'react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { FieldChange } from '@/domain/workspace-shell/changeComparison';
import type { ContentSnapshot, ContentVersion } from '@/domain/workspace-shell/content';
import palette from '../palette.module.css';
import shell from '../Shell.module.css';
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
  const afterClose = useRef<(() => void) | null>(null);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button className={local.primary} type="button">
          处理本地修改
        </button>
      </DialogTrigger>
      <DialogContent
        className={`${palette.scope} ${shell.confirm}`}
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          const done = afterClose.current;
          if (!done) return;
          afterClose.current = null;
          event.preventDefault();
          done();
        }}
      >
        <DialogTitle>如何处理这 {pending.fields.length} 项本地修改？</DialogTitle>
        <DialogDescription>
          副本 {pending.copy} 中的{pending.fields.join('、')}
          尚未保存。放弃会把这些字段恢复到工作区修订 {revision}
          ，已保存的草稿保持原样。
        </DialogDescription>
        <div>
          <DialogClose asChild>
            <button type="button">取消</button>
          </DialogClose>
          <DialogClose asChild>
            <button
              type="button"
              data-discard=""
              onClick={() => {
                afterClose.current = discard;
              }}
            >
              放弃本地修改
            </button>
          </DialogClose>
          <DialogClose asChild>
            <button
              type="button"
              data-confirm=""
              onClick={() => {
                afterClose.current = pending.onSave;
              }}
            >
              选择保存
            </button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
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
    return (
      <div className={local.actions}>
        <span>
          {fixed ? `快照 ${version.id}` : `修订 ${version.revision}`} · {changes.length} 个字段
        </span>
        <button
          key={version.kind}
          className={local.primary}
          type="button"
          onClick={(event) => {
            if (event.detail <= 1) run(onProceed);
          }}
        >
          {fixed ? '确认模拟提交' : '准备审阅'}
        </button>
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
