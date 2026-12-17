import { useRef, useState } from 'react';
import { useShellCopy } from './copy';
import type { Message, Thread, ThreadProject } from './shell';

export function useLocalConversations(
  initial: ThreadProject[],
  replies?: (project: string) => string[]
) {
  const { newChat } = useShellCopy();
  const [items, setItems] = useState(initial); // Preview data is local to this mount.
  const [active, setActive] = useState({
    project: initial[0].id,
    thread: initial[0].threads[0].id,
  });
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
    changeProject(project, (threads) => [{ id, name: newChat, messages: [] }, ...threads]);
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
        thread.name === newChat &&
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
    const choices = replies?.(project) ?? [];
    const current = items.find((p) => p.id === project)?.threads.find((t) => t.id === thread);
    if (!current || (text === undefined && !choices.length)) return;
    const index = current.messages.filter((m) => m.author === 'assistant').length;
    add(project, thread, {
      id: 'message-' + ++sequence.current,
      author: text === undefined ? 'assistant' : 'user',
      text: text ?? choices[index % choices.length],
    });
  }

  return { projects: items, active, select, update, send, add };
}
