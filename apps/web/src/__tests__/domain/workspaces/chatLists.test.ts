import { expect, it } from 'vitest';
import { copyableChat, copyableReply } from '@/domain/workspaces/chatCopy';
import { chatsByDay } from '@/domain/workspaces/shellConversations';

it('puts chats under the day of their last message and leaves out empty days', () => {
  const now = new Date(2026, 3, 6, 9);
  const at = (day: number, hour = 12) => new Date(2026, 3, day, hour).toISOString();
  const chat = (id: string, activeAt?: string) => ({ id, name: id, activeAt });
  const items = [
    chat('later', at(7)),
    chat('now', at(6, 8)),
    chat('late last night', at(5, 23)),
    chat('two days', at(4)),
    chat('a week', at(-1)),
    chat('more', at(-2)),
    chat('unknown'),
  ];
  const groups = (list: typeof items) =>
    chatsByDay(list, now).map(({ label, items }) => [label, items.map(({ id }) => id)]);
  expect(groups(items)).toEqual([
    ['Today', ['later', 'now']],
    ['Yesterday', ['late last night']],
    ['Previous 7 days', ['two days', 'a week']],
    ['Older', ['more', 'unknown']],
  ]);
  expect(groups([items[3]!])).toEqual([['Previous 7 days', ['two days']]]);
});

it('copies a chat as Markdown, with panel references as plain words', () => {
  expect(
    copyableReply('See [the price](#workspace-field:1) and [a page](https://a.example).')
  ).toBe('See the price and [a page](https://a.example).');
  expect(
    copyableChat('Hotels', [
      { role: 'user', content: 'Which one? ' },
      { role: 'system', content: 'hidden' },
      { role: 'assistant', content: '**Kanra**' },
    ])
  ).toBe('# Hotels\n\n**You:**\n\nWhich one?\n\n**T3X:**\n\n**Kanra**\n');
});
