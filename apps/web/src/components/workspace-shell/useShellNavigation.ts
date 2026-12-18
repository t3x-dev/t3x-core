import { useLayoutEffect, useRef, useState } from 'react';
import { type SidebarProps, useConversationSidebar } from './ConversationSidebar';
import type { WorkspaceShellHandle } from './WorkspaceShell';

export function useShellNavigation({
  projects,
  active,
  select,
  update,
  sidebarPreference,
  renderList,
  allowCreate,
}: {
  projects: SidebarProps['projects'];
  renderList?: SidebarProps['renderList'];
  allowCreate?: boolean;
  active: SidebarProps['active'];
  select: SidebarProps['onSelect'];
  update?: SidebarProps['onChange'];
  sidebarPreference?: { open: boolean; setOpen: (open: boolean) => void };
}) {
  const workspace = useRef<WorkspaceShellHandle>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [localOpen, setLocalOpen] = useState(false);
  const open = sidebarPreference?.open ?? localOpen;
  const setOpen = sidebarPreference?.setOpen ?? setLocalOpen;

  const previous = useRef(active);
  const sidebar = useConversationSidebar({
    open,
    projects,
    active,
    onSelect: select,
    onChange: update,
    renderList,
    allowCreate,
    onClose: () => setOpen(false),
    restoreFocus: () => toggle.current?.focus(),
  });

  useLayoutEffect(() => {
    if (previous.current === active) return;
    previous.current = active;
    workspace.current?.showConversation();
  }, [active]);

  function forProject(id: string) {
    const visible = active.project === id;
    return {
      ref: visible ? workspace : null,
      current: visible ? active.thread : '',
      navigation: {
        open,
        sidebar: visible ? sidebar : null,
        trigger: visible ? toggle : null,
        toggle: () => setOpen(true),
      },
    };
  }
  return { workspace, forProject };
}
