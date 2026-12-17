import { ArrowUp, ArrowUpRight, Check, ChevronDown, MessagesSquare, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import palette from './palette.module.css';
import styles from './Shell.module.css';
import { resolveTool, type Thread, type Tool } from './shell';
import { useReadingPosition } from './useReadingPosition';

export function ThreadPicker({
  threads,
  current,
  onSwitch,
}: {
  threads: Thread[];
  current: string;
  onSwitch: (id: string) => void;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={styles.threadPicker} title="切换会话">
          <MessagesSquare size={18} data-tone="purple" />
          {threads.find((thread) => thread.id === current)?.name}
          <ChevronDown size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className={`${palette.scope} ${styles.menu}`}
        align="start"
        sideOffset={6}
        collisionPadding={12}
        aria-label="切换会话"
      >
        <h3>会话</h3>
        {threads.map((thread) => (
          <PopoverClose key={thread.id} asChild>
            <button
              type="button"
              onClick={() => onSwitch(thread.id)}
              aria-current={thread.id === current}
            >
              <MessagesSquare size={16} data-tone="purple" />
              {thread.name}
              {thread.id === current && <Check size={16} />}
            </button>
          </PopoverClose>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function Conversation({
  thread,
  visible,
  tools,
  onOpen,
  onMessage,
}: {
  thread: Thread;
  visible: boolean;
  tools: Tool[];
  onOpen: (id: string, origin: HTMLButtonElement) => void;
  onMessage: (text: string) => void;
}) {
  const [input, setInput] = useState('');
  const history = useReadingPosition(true);

  function send() {
    if (!input.trim()) return;
    onMessage(input.trim());
    setInput('');
    const viewport = history.current;
    if (viewport) viewport.scrollTop = viewport.scrollHeight;
  }

  return (
    <div className={styles.conversation} hidden={!visible}>
      <div className={styles.history} ref={history} role="log" aria-label={thread.name}>
        <div className={styles.messages}>
          {thread.messages.map((message) =>
            message.author === 'user' ? (
              <p className={styles.question} key={message.id}>
                {message.text}
              </p>
            ) : (
              <div className={styles.answer} key={message.id}>
                <strong>
                  <Sparkles size={17} data-tone="purple" />
                  T3X
                </strong>
                <p>{message.text}</p>
                {message.references && (
                  <div className={styles.references}>
                    {message.references.map((id) => {
                      const tool = resolveTool(tools, id);
                      if (!tool) return <span key={id}>无法找到原引用</span>;
                      return (
                        <button
                          type="button"
                          key={id}
                          onClick={(event) => onOpen(id, event.currentTarget)}
                        >
                          <tool.icon size={16} data-tone={tool.tone} />
                          {tool.label}
                          <ArrowUpRight size={14} />
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>
      <form
        className={styles.composer}
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <textarea
          placeholder="继续对话…"
          aria-label="输入消息"
          value={input}
          rows={2}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
        />
        <div>
          <span>仅在本页模拟，刷新后清空</span>
          <button
            type="submit"
            disabled={!input.trim()}
            aria-label="发送模拟消息"
            title="发送模拟消息"
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </form>
    </div>
  );
}
