import { useState } from 'react';
import type { Appearance } from './shell';

export const appearances = [
  {
    id: 'continuous',
    name: '通栏',
    description: '对话和工具共用底色，以细线分隔。',
    short: '共用底色，细线分区',
  },
  {
    id: 'cards',
    name: '双卡',
    description: '对话和工具各有边界，中间留出间距。',
    short: '对话和工具各有边界',
  },
  {
    id: 'inset',
    name: '右侧嵌板',
    description: '对话融入背景，工具与选中的标签连在一起。',
    short: '标签与工具连在一起',
  },
] as const;

// The page owns both values, including while the tool is closed or hidden.
export function useAppearance(initial: Appearance) {
  const [applied, setApplied] = useState(initial);
  const [shown, show] = useState(initial);
  return {
    shown,
    applied,
    previewing: shown !== applied,
    show,
    cancel: () => show(applied),
    apply: () => setApplied(shown),
    status: (option: Appearance) =>
      option === applied ? '已应用' : option === shown ? '试看中' : '',
  };
}

export type AppearanceState = ReturnType<typeof useAppearance>;
