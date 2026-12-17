import { Layers } from 'lucide-react';
import { ContentBrowser } from '@/components/workspace-shell/cards/ContentBrowser';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { type ContentSnapshot, contentId } from '@/domain/workspace-shell/content';
import { baseline, committedChanges, fixedReview, previousCommit } from './network';
import type { Session, Step } from './session';

function describe(snapshot: ContentSnapshot, step: Step, working: boolean) {
  const { version } = snapshot;
  switch (version.kind) {
    case 'local':
      return {
        title: '副本内容 ' + version.id,
        label: working ? '工作副本 ' + version.id + ' · 未保存' : '更新前的本地副本 ' + version.id,
        compare: step.pending && { id: comparisonId(step.pending), label: '查看本地差异' },
      };
    case 'working':
      return {
        title: working ? '工作副本' : '副本内容 ' + version.id,
        label:
          (working ? '工作副本' : '当时的工作副本 ' + version.id) +
          ' · 与草稿一致，工作区修订 ' +
          version.revision,
        compare: { id: comparisonId(step.cumulative), label: '查看草稿差异' },
      };
    case 'draft':
      return {
        title: '草稿内容 ' + version.revision,
        label: '已保存草稿 · 工作区修订 ' + version.revision,
        compare: { id: comparisonId(step.cumulative), label: '对比基线提交 A' },
      };
    case 'review':
      return {
        title: '审阅 ' + version.id,
        label: `固定审阅 ${version.id} · 工作区修订 ${version.revision}`,
        compare: { id: comparisonId(step.cumulative), label: '查看当时的草稿差异' },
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

export function contentTools(session: Session, edit: Pick<Tool, 'id' | 'label'>): Tool[] {
  const [latest] = session;
  const initial = session[session.length - 1];
  const subjects = new Map<string, { snapshot: ContentSnapshot; step: Step }>();
  function include(snapshot: ContentSnapshot, step: Step) {
    const id = contentId(snapshot);
    if (!subjects.has(id)) subjects.set(id, { snapshot, step });
  }
  include(latest.work, latest);
  include(latest.saved, latest);
  for (const step of session) {
    if (step.kind === 'prepared') include(step.snapshot, step);
  }
  for (const snapshot of [fixedReview, baseline, previousCommit]) include(snapshot, initial);
  for (const step of session.slice(1)) {
    include(step.saved, step);
    include(step.work, step);
  }
  const active = contentId(latest.work);
  const versions = Array.from(subjects, ([id, { snapshot, step }]) => ({
    id,
    snapshot,
    step,
    ...describe(snapshot, step, id === active),
  }));
  // Applying one's own edits moves the live view. The separate update example
  // starts a new copy and leaves the original tab pinned to L1.
  const sample = session.find((step) => step.kind === 'sample');
  const live = 'work:' + contentId(sample?.work ?? initial.work);
  return versions.map((current) => {
    const { snapshot, step } = current;
    const working = current.id === active;
    const tabId = working
      ? live
      : sample && current.id === contentId(initial.work)
        ? 'work:' + current.id
        : current.id;
    const newer =
      snapshot.version.kind !== 'commit' &&
      step.saved.version.revision !== latest.saved.version.revision
        ? { id: contentId(latest.saved), label: '查看修订 ' + latest.saved.version.revision }
        : undefined;
    return {
      id: tabId,
      aliases: tabId === current.id ? undefined : [current.id],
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
          edit={working ? edit : undefined}
          newer={newer}
          onOpen={openTool}
        />
      ),
    };
  });
}
