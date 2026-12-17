import { type PointerEvent, type ReactElement, useEffect, useRef, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { type SidebarChat, useChatPreview } from '@/hooks/workspaces/useAccountChats';

export const NEW_WORKSPACE_CONVERSATION_TITLE = 'New conversation';

export function savedChatTitle(chat: SidebarChat) {
  const title = chat.title?.trim();
  return title && title !== NEW_WORKSPACE_CONVERSATION_TITLE ? title : 'Untitled chat';
}

function ChatExcerpt({ chat }: { chat: SidebarChat }) {
  const { messages, error, more, loading, loadEarlier } = useChatPreview(
    chat.project_id,
    chat.conversation_id
  );
  return (
    <>
      <header className="border-b px-3 py-2">
        <p className="truncate font-semibold">{savedChatTitle(chat)}</p>
        {chat.origin ? (
          <p className="truncate text-xs text-[var(--text-secondary)]">
            {chat.origin.project_name} · {chat.origin.branch}
          </p>
        ) : null}
      </header>
      <section
        className="max-h-[min(18rem,50vh)] overflow-y-auto overscroll-contain space-y-3 p-3 text-[13px] leading-5"
        aria-label="Chat history"
      >
        {error ? <p>This conversation is no longer available.</p> : null}
        {loading ? <output>Loading messages…</output> : null}
        {!loading && !error && more ? (
          <button type="button" className="text-xs underline" onClick={loadEarlier}>
            Load earlier messages
          </button>
        ) : null}
        {!loading && !error && !messages.length ? <p>No messages yet.</p> : null}
        {[...messages].reverse().map((turn) => (
          <div key={turn.turn_hash}>
            <strong className="text-xs text-[var(--text-secondary)]">
              {turn.role === 'user' ? 'You' : turn.role === 'assistant' ? 'Assistant' : turn.role}
            </strong>
            <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.content}</p>
          </div>
        ))}
      </section>
    </>
  );
}

// The row remains an ordinary button. Hovering may read a chat but never selects it.
export function AccountChatPreview({
  chat,
  children,
}: {
  chat: SidebarChat;
  children: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Reattaching the account rail after a switch can synthesize pointerenter
  // under a stationary cursor. Only genuine movement should reopen the preview.
  const clicked = useRef<{ x: number; y: number } | null>(null);
  const cancel = () => clearTimeout(timer.current);
  function hover(event: PointerEvent) {
    if (event.pointerType === 'touch') return;
    const point = clicked.current;
    if (point && Math.abs(event.clientX - point.x) < 2 && Math.abs(event.clientY - point.y) < 2)
      return;
    clicked.current = null;
    cancel();
    timer.current = setTimeout(() => setOpen(true), 260);
  }
  useEffect(() => () => clearTimeout(timer.current), []);
  function close() {
    cancel();
    setOpen(false);
  }
  function leave() {
    cancel();
    timer.current = setTimeout(close, 200);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <PopoverAnchor
        asChild
        onPointerEnter={hover}
        onPointerMove={(event) => {
          if (clicked.current) hover(event);
        }}
        onPointerLeave={leave}
        onPointerDown={(event) => {
          clicked.current = { x: event.clientX, y: event.clientY };
          close();
        }}
        onClickCapture={close}
      >
        {children}
      </PopoverAnchor>
      <PopoverContent
        side="right"
        align="start"
        sideOffset={44}
        collisionPadding={12}
        role="region"
        aria-label="Conversation preview"
        className="w-[min(21rem,calc(100vw-24px))] overflow-hidden rounded-xl p-0 shadow-lg"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerEnter={cancel}
        onPointerLeave={leave}
      >
        {open ? <ChatExcerpt chat={chat} /> : null}
      </PopoverContent>
    </Popover>
  );
}
