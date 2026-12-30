import { PanelLeftClose, Search, SquarePen } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { useCompactViewport } from '@/hooks/shared/useChatCompactViewport';
import styles from './ConversationSidebar.module.css';
import { english as copy } from './copy';
import palette from './palette.module.css';

export interface SidebarProps {
  allowCreate?: boolean;
  renderList: (query: string, visit: (action: () => void) => void) => ReactNode;
  open: boolean;
  onClose: () => void;
  restoreFocus: () => void;
  onCreate: () => void;
}

const normalize = (text: string) => text.normalize('NFKC').trim().toLowerCase();

/** Too narrow for the list and the chat side by side. */
export const useSidebarDrawer = () => useCompactViewport('(max-width: 999px)');

export function useConversationSidebar({
  open,
  onClose,
  restoreFocus,
  onCreate,
  allowCreate = true,
  renderList,
}: SidebarProps) {
  const drawer = useSidebarDrawer();
  const [search, setSearch] = useState('');
  const query = normalize(search);
  const pending = useRef<(() => void) | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  // Restoring a docked sidebar on page entry should not take keyboard focus.
  const wasOpen = useRef(open);
  useEffect(() => {
    if (open && !wasOpen.current && !drawer) searchInput.current?.focus();
    // Neither should making the window wide enough for the sidebar.
    wasOpen.current = open || drawer;
  }, [open, drawer]);

  function visit(action: () => void) {
    setSearch('');
    if (drawer) {
      // Move focus to the chosen conversation after the drawer releases it.
      pending.current = action;
      onClose();
    } else action();
  }
  const content = (
    <nav className={styles.sidebar} aria-label={copy.sidebar}>
      <div className={styles.title}>
        {drawer ? (
          <SheetTitle>{copy.conversations}</SheetTitle>
        ) : (
          <>
            <h2>{copy.conversations}</h2>
            <button
              type="button"
              className={styles.icon}
              aria-label={copy.closeSidebar}
              title={copy.closeSidebar}
              onClick={() => {
                onClose();
                requestAnimationFrame(restoreFocus);
              }}
            >
              <PanelLeftClose size={18} />
            </button>
          </>
        )}
      </div>
      <div className={styles.body}>
        {allowCreate && (
          <button type="button" className={styles.create} onClick={() => visit(onCreate)}>
            <SquarePen size={17} />
            {copy.newChat}
          </button>
        )}
        <div className={styles.search}>
          <Search size={16} />
          <input
            type="search"
            ref={searchInput}
            aria-label={copy.searchChats}
            placeholder={copy.searchChats}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && search) {
                event.preventDefault();
                setSearch('');
              }
            }}
          />
        </div>
        <div className={styles.scroll}>{open && renderList(query, visit)}</div>
      </div>
    </nav>
  );
  if (!drawer) {
    return (
      <div className={styles.dock} inert={!open} aria-hidden={!open}>
        {content}
      </div>
    );
  }
  return (
    <Sheet
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose();
      }}
    >
      <SheetContent
        side="left"
        className={`${palette.scope} ${styles.drawer}`}
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (search) {
            e.preventDefault();
            setSearch('');
          }
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const select = pending.current;
          pending.current = null;
          if (select) select();
          else restoreFocus();
        }}
      >
        {content}
      </SheetContent>
    </Sheet>
  );
}
