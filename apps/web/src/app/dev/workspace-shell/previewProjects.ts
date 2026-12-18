import type { ThreadProject } from '@/components/workspace-shell/shell';
import { useLocalConversations } from '@/components/workspace-shell/useLocalConversations';
import { initialThreads, replies } from './examples';

export const productId = 'project-notes';

const projects: ThreadProject[] = [
  { id: productId, name: '产品需求', threads: initialThreads },
  {
    id: 'user-guide',
    name: '使用手册',
    threads: [
      {
        id: 'downloads',
        name: '下载指南',
        messages: [
          { id: 'q1', author: 'user', text: '手册里需要说明怎么在出发前下载项目。' },
          {
            id: 'a1',
            author: 'assistant',
            text: '先在下载管理里选择项目，等下载完成，再断网打开一次，确认能读到内容。',
            references: ['download'],
          },
        ],
      },
      {
        id: 'sharing',
        name: '分享与协作',
        messages: [
          { id: 'q1', author: 'user', text: '同事只需要读这份手册，怎么分享给他？' },
          {
            id: 'a1',
            author: 'assistant',
            text: '可以给他一个只读链接。需要一起编辑时，再邀请他加入项目。',
            references: ['sharing', 'members'],
          },
        ],
      },
    ],
  },
];

const guideReplies = ['可以把这个步骤写在操作示例的前面。', '再补一张操作截图，读者可以对照着试。'];

export function usePreviewProjects() {
  return useLocalConversations(projects, (project) =>
    project === productId ? replies : guideReplies
  );
}
