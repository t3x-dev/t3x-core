import { Layers } from 'lucide-react';
import { ContentBrowser } from '@/components/workspace-shell/cards/ContentBrowser';
import type { Tool } from '@/components/workspace-shell/shell';
import { comparisonId } from '@/domain/workspace-shell/changeComparison';
import { type ContentSnapshot, contentId } from '@/domain/workspace-shell/content';
import type { Sample } from './network';
import type { SampleCopy } from './sample';
import type { Session, Step } from './session';

export function createContentTools(
  { baseline, committedChanges, fixedReview, previousCommit }: Sample,
  copy: SampleCopy
) {
  function describe(snapshot: ContentSnapshot, step: Step, working: boolean) {
    const { version } = snapshot;
    switch (version.kind) {
      case 'local':
        return {
          title: copy.copyPrefix + version.id,
          label: working
            ? copy.copyLabel + version.id + copy.unsavedLabel
            : copy.originalCopy + version.id,
          compare: step.pending && { id: comparisonId(step.pending), label: copy.viewLocal },
        };
      case 'working':
        return {
          title: working ? copy.workingCopy : copy.copyPrefix + version.id,
          label:
            (working ? copy.workingCopy : copy.earlierCopy + version.id) +
            copy.cleanRevision +
            version.revision,
          compare: { id: comparisonId(step.cumulative), label: copy.showDraftDiff },
        };
      case 'draft':
        return {
          title: copy.draftPrefix + version.revision,
          label: copy.savedVersion(version.revision),
          compare: { id: comparisonId(step.cumulative), label: copy.compareBase },
        };
      case 'review':
        return {
          title: copy.reviewPrefix + version.id,
          label: copy.sampleSnapshot(version.id, version.revision),
          compare: { id: comparisonId(step.cumulative), label: copy.originalDraftChanges },
        };
      case 'commit': {
        const base = version.id === baseline.version.id;
        return {
          title: copy.commitPrefix + version.id,
          label: copy.committed + version.id + (base ? copy.draftBase : ''),
          compare: {
            id: comparisonId(committedChanges),
            label: base ? copy.previous : copy.compareA,
          },
        };
      }
    }
  }

  return function contentTools(session: Session, edit: Pick<Tool, 'id' | 'label'>): Tool[] {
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
          ? {
              id: contentId(latest.saved),
              label: copy.goToRevision + latest.saved.version.revision,
            }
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
            label: working ? copy.browse : current.label,
            keywords: [
              current.label,
              snapshot.path,
              copy.browseTerms,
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
  };
}
