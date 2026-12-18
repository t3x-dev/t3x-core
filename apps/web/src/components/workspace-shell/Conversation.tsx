import { ArrowUp, ArrowUpRight, Sparkles } from 'lucide-react';
import { type Ref, useState } from 'react';
import { useShellCopy } from './copy';
import styles from './Shell.module.css';
import { resolveTool, type Thread, type Tool } from './shell';
import { useReadingPosition } from './useReadingPosition';

export function Conversation({
  thread,
  visible,
  inputRef,
  tools,
  onOpen,
  onMessage,
}: {
  thread: Thread;
  visible: boolean;
  inputRef?: Ref<HTMLTextAreaElement>;
  tools: Tool[];
  onOpen: (id: string, origin: HTMLButtonElement) => void;
  onMessage: (text: string) => void;
}) {
  const copy = useShellCopy();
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
          {thread.messages.length === 0 && <p className={styles.welcome}>{copy.welcome}</p>}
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
                      if (!tool) return <span key={id}>{copy.missingReference}</span>;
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
          ref={inputRef}
          placeholder={thread.messages.length ? copy.continueChat : copy.placeholder}
          aria-label={copy.message}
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
          <span>{copy.previewNote}</span>
          <button type="submit" disabled={!input.trim()} aria-label={copy.send} title={copy.send}>
            <ArrowUp size={18} />
          </button>
        </div>
      </form>
    </div>
  );
}
