import { useLayoutEffect, useRef } from 'react';
import { type SidebarProps, useConversationSidebar } from './ConversationSidebar';
import type { WorkspaceShellHandle } from './WorkspaceShell';

export function useShellNavigation({
  current,
  create,
  sidebarPreference,
  renderList,
  allowCreate,
}: {
  /** The conversation that is showing. Changing it puts the keyboard back in the chat. */
  current: string;
  create: () => void;
  renderList: SidebarProps['renderList'];
  allowCreate?: boolean;
  sidebarPreference: { open: boolean; setOpen: (open: boolean) => void };
}) {
  const workspace = useRef<WorkspaceShellHandle>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { open, setOpen } = sidebarPreference;
  const previous = useRef(current);
  const sidebar = useConversationSidebar({
    open,
    onCreate: create,
    renderList,
    allowCreate,
    onClose: () => setOpen(false),
    restoreFocus: () => toggle.current?.focus(),
  });

  useLayoutEffect(() => {
    if (previous.current === current) return;
    previous.current = current;
    workspace.current?.showConversation();
  }, [current]);

  return {
    workspace,
    navigation: { open, sidebar, trigger: toggle, toggle: () => setOpen(true) },
  };
}
