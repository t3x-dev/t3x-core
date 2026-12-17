import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { WorkspaceRouteContext } from '@/hooks/workspaces/workspaceRoute';

interface Rail {
  target: HTMLDivElement;
  content: ReactNode;
}
const RailContext = createContext<React.Dispatch<React.SetStateAction<Rail | null>> | null>(null);

// Draft editors have independent lifetimes. Keep a single account list (including
// folder disclosures and scroll position) while the active editor's grid changes.
export function AccountRailProvider({ children }: { children: ReactNode }) {
  const [rail, setRail] = useState<Rail | null>(null);
  const [host] = useState(() => {
    if (typeof document === 'undefined') return null;
    const element = document.createElement('div');
    element.style.display = 'contents';
    return element;
  });
  const target = rail?.target;
  useLayoutEffect(() => {
    if (!host || !target) return;
    target.append(host);
    return () => host.remove();
  }, [host, target]);
  return (
    <RailContext.Provider value={setRail}>
      {children}
      {host && rail && createPortal(rail.content, host)}
    </RailContext.Provider>
  );
}

export function AccountRail({ children }: { children: ReactNode }) {
  const publish = useContext(RailContext);
  const route = useContext(WorkspaceRouteContext);
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const target = slot.current;
    if (!target || !publish || !route || route.reveal) return;
    publish({
      target,
      content: (
        <WorkspaceRouteContext.Provider value={route}>{children}</WorkspaceRouteContext.Provider>
      ),
    });
    return () => publish((current) => (current?.target === target ? null : current));
  }, [publish, children, route]);
  if (!publish || !route) return children;
  return <div className="contents" ref={slot} />;
}
