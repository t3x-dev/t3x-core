import { useRef, useState } from 'react';
import type { Message, Thread, ThreadProject } from '@/components/workspace-shell/shell';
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
  const [items, setItems] = useState(projects);
  const [active, setActive] = useState({ project: productId, thread: initialThreads[0].id });
  const sequence = useRef(0);

  function changeProject(project: string, change: (threads: Thread[]) => Thread[]) {
    setItems((previous) =>
      previous.map((p) => (p.id === project ? { ...p, threads: change(p.threads) } : p))
    );
  }

  function select(project: string, thread?: string) {
    if (thread) {
      setActive({ project, thread });
      return;
    }
    const id = 'new-' + ++sequence.current;
    changeProject(project, (threads) => [{ id, name: '新对话', messages: [] }, ...threads]);
    setActive({ project, thread: id });
  }

  function update(project: string, id: string, patch: Partial<Pick<Thread, 'pinned' | 'name'>>) {
    changeProject(project, (threads) =>
      threads.map((thread) => (thread.id === id ? { ...thread, ...patch } : thread))
    );
  }

  function add(project: string, id: string, message: Message) {
    changeProject(project, (threads) => {
      const thread = threads.find((t) => t.id === id);
      if (!thread) return threads;
      const first =
        thread.name === '新对话' &&
        message.author === 'user' &&
        !thread.messages.some((m) => m.author === 'user');
      const name = first
        ? Array.from(message.text.replace(/\s+/g, ' ')).slice(0, 32).join('')
        : thread.name;
      return [
        { ...thread, name, messages: [...thread.messages, message] },
        ...threads.filter((t) => t.id !== id),
      ];
    });
  }

  function send(text?: string) {
    const { project, thread } = active;
    const choices = project === productId ? replies : guideReplies;
    const current = items.find((p) => p.id === project)?.threads.find((t) => t.id === thread);
    if (!current) return;
    const index = current.messages.filter((m) => m.author === 'assistant').length;
    add(project, thread, {
      id: 'message-' + ++sequence.current,
      author: text === undefined ? 'assistant' : 'user',
      text: text ?? choices[index % choices.length],
    });
  }

  return { projects: items, active, select, update, send, add };
}
