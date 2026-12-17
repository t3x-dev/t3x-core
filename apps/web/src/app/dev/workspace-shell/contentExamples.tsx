import { Layers } from 'lucide-react';
import { ContentBrowser } from '@/components/workspace-shell/cards/ContentBrowser';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { type ContentSnapshot, contentId } from '@/domain/workspace-shell/content';
import {
  baseline,
  cleanCopy,
  committedChanges,
  draft,
  fixedReview,
  local,
  localCopy,
  nextDraft,
  previousCommit,
  savedDraft,
  updated,
} from './network';

function describe(snapshot: ContentSnapshot, hasUpdate: boolean) {
  const { version } = snapshot;
  switch (version.kind) {
    case 'local':
      return {
        title: '副本内容 ' + version.id,
        label: hasUpdate
          ? '更新前的本地副本 ' + version.id
          : '工作副本 ' + version.id + ' · 未保存',
        compare: { id: comparisonId(local), label: '查看本地差异' },
      };
    case 'working':
      return {
        title: '工作副本',
        label: '工作副本 · 与草稿一致，工作区修订 ' + version.revision,
        compare: { id: comparisonId(updated), label: '查看草稿差异' },
      };
    case 'draft':
      return {
        title: '草稿内容 ' + version.revision,
        label: '已保存草稿 · 工作区修订 ' + version.revision,
        compare: {
          id: comparisonId(version.revision === savedDraft.version.revision ? draft : updated),
          label: '对比基线提交 A',
        },
      };
    case 'review':
      return {
        title: '审阅 ' + version.id,
        label: `固定审阅 ${version.id} · 工作区修订 ${version.revision}`,
        compare: { id: comparisonId(draft), label: '查看当时的草稿差异' },
      };
    case 'commit': {
      const base = version.id === baseline.version.id;
      return {
        title: '提交 ' + version.id,
        label: '已提交版本 ' + version.id + (base ? ' · 草稿基线' : ''),
        compare: {
          id: comparisonId(committedChanges),
          label: base ? '与上一版比较' : '对比提交 A',
        },
      };
    }
  }
}

export function contentTools(hasUpdate: boolean): Tool[] {
  const snapshots = [
    ...(hasUpdate ? [cleanCopy, nextDraft] : [localCopy, savedDraft]),
    fixedReview,
    baseline,
    previousCommit,
    ...(hasUpdate ? [savedDraft, localCopy] : []),
  ];
  const versions = snapshots.map((snapshot) => ({
    snapshot,
    id: contentId(snapshot),
    ...describe(snapshot, hasUpdate),
  }));
  const active = contentId(hasUpdate ? cleanCopy : localCopy);
  const previous = new Set([savedDraft, localCopy, fixedReview].map(contentId));
  return versions.map((current) => {
    const { snapshot } = current;
    const working = current.id === active;
    const newer =
      hasUpdate && previous.has(current.id)
        ? { id: contentId(nextDraft), label: '查看修订 8' }
        : undefined;
    return {
      id: current.id,
      label: `${snapshot.name} · ${current.title}`,
      icon: Layers,
      tone: 'blue',
      entries: [
        {
          section: working ? 'common' : 'search',
          label: working ? '浏览内容' : current.label,
          keywords: [
            current.label,
            snapshot.path,
            '浏览内容 结构 YAML',
            ...Object.entries(snapshot.data).flatMap(([key, value]) => [
              snapshot.path + '.' + key,
              snapshot.fields[key]?.label,
              JSON.stringify(value),
            ]),
          ].join(' '),
        },
      ],
      render: ({ openTool }) => (
        <ContentBrowser
          snapshot={snapshot}
          versions={versions}
          current={current}
          compare={current.compare}
          newer={newer}
          onOpen={openTool}
        />
      ),
    };
  });
}
