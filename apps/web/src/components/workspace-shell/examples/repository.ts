import type { Thread } from '../shell';
import { sample, sampleCopy } from './sample';
import { createPreviewTools } from './tools';
import { versionHistoryId } from './versionExamples';

export const preview = createPreviewTools(sample, sampleCopy);
export const threads: Thread[] = [
  { id: 'timeout', name: sample.savedDraft.name, messages: preview.networkDiscussion },
  {
    id: 'history',
    name: sampleCopy.versionHistory,
    messages: [
      { id: 'question', author: 'user', text: 'Which version changed the timeout?' },
      {
        id: 'answer',
        author: 'assistant',
        text: 'Commit A increased the timeout from 15 to 30 seconds.',
        references: [versionHistoryId],
      },
    ],
  },
];
