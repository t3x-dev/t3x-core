import { createActivityTools } from './activityExamples';
import { createChangeExamples } from './changeExamples';
import { createContentTools } from './contentExamples';
import { useExampleSession } from './editExamples';
import type { Sample } from './network';
import type { SampleCopy } from './sample';
import { createSessions } from './session';
import { createVersionTools } from './versionExamples';

// Compose sample data once per preview. Each mounted page keeps its own edits and decisions.
export function createPreviewTools(sample: Sample, copy: SampleCopy) {
  const { changeTools, networkDiscussion, draftUpdate } = createChangeExamples(sample, copy);
  const contentTools = createContentTools(sample, copy);
  const versionTools = createVersionTools(sample, copy);
  const activityTools = createActivityTools(sample, copy);
  const sessions = createSessions(sample);
  return {
    networkDiscussion,
    draftUpdate,
    changeTools,
    ...sessions,
    useTools() {
      const { session, editor, save, review, simulate } = useExampleSession(copy, sessions);
      const tools = [
        ...contentTools(session, editor),
        editor,
        ...changeTools(session, save),
        ...versionTools,
        ...activityTools(session),
        review,
        save,
      ];
      return { tools, session, simulate };
    },
  };
}
