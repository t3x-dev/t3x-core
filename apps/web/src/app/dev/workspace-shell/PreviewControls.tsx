import { ArrowUpRight, Check, FileClock, MessageSquarePlus, PanelsTopLeft } from 'lucide-react';
import { useRef, useState } from 'react';
import type { AppearanceState } from '@/components/workspace-shell/appearance';
import {
  AppearanceActions,
  AppearanceThumbnail,
} from '@/components/workspace-shell/cards/AppearanceSettings';
import { ToolCard } from '@/components/workspace-shell/ToolCard';
import styles from './Preview.module.css';
import { previewCopy } from './previewCopy';

export interface PreviewActions {
  onReply: () => void;
  onUpdate?: () => void;
  sampleShown?: boolean;
}

export function PreviewControls({
  appearance,
  openAppearance,
  onReply,
  onUpdate,
  sampleShown,
}: PreviewActions & {
  appearance: AppearanceState;
  openAppearance: () => void;
}) {
  const applied = useRef<HTMLButtonElement>(null);
  const trial = useRef<HTMLButtonElement>(null);
  const [replyCount, setReplyCount] = useState(0);
  return (
    <ToolCard
      action={<AppearanceActions appearance={appearance} applied={applied} trial={trial} />}
    >
      <div className={styles.options}>
        <h2>
          <PanelsTopLeft size={22} data-tone="teal" />
          样稿控制
        </h2>
        <div className={styles.settingLinks}>
          <h3>工作区风格</h3>
          <button type="button" onClick={openAppearance}>
            打开外观设置
            <ArrowUpRight size={15} />
          </button>
        </div>
        <div className={styles.choices}>
          {previewCopy.layouts.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              ref={
                id === appearance.applied ? applied : id === appearance.shown ? trial : undefined
              }
              aria-label={name}
              aria-description={appearance.status(id) || undefined}
              aria-pressed={appearance.shown === id}
              onClick={() => appearance.show(id)}
            >
              <AppearanceThumbnail variant={id} />
              <strong>{name}</strong>
              <span>
                {appearance.shown === id && <Check size={13} aria-hidden="true" />}
                {appearance.status(id)}
              </span>
            </button>
          ))}
        </div>
        <section className={styles.examples}>
          <h3>模拟数据</h3>
          {sampleShown !== undefined && (
            <button type="button" className={styles.reply} disabled={!onUpdate} onClick={onUpdate}>
              <FileClock size={17} />
              {onUpdate
                ? '模拟草稿更新'
                : sampleShown
                  ? '已模拟更新至工作区修订 8'
                  : '已手动编辑，暂停模拟更新'}
            </button>
          )}
          <button
            type="button"
            className={styles.reply}
            onClick={() => {
              onReply();
              setReplyCount((n) => n + 1);
            }}
          >
            <MessageSquarePlus size={17} />
            追加示例回复
          </button>
          <output>{replyCount > 0 && `已追加 ${replyCount} 条示例回复`}</output>
        </section>
      </div>
    </ToolCard>
  );
}
