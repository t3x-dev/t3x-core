'use client';

import {
  Bot,
  Eye,
  GitBranch,
  Info,
  type LucideIcon,
  PackageOpen,
  Shapes,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { cn } from '@/utils/cn';
import { repositorySettingsHistoryData } from '@/utils/repositorySettingsReturn';
import styles from './ProjectSettingsNav.module.css';

export const PROJECT_SETTINGS_GROUPS: Array<{
  label: string;
  items: Array<{ icon: LucideIcon; id: string; label: string }>;
}> = [
  {
    label: 'Repository',
    items: [
      { id: 'general', label: 'General', icon: Info },
      { id: 'appearance', label: 'Appearance', icon: Shapes },
      { id: 'visibility', label: 'Visibility', icon: Eye },
      { id: 'access', label: 'Access', icon: Users },
      { id: 'branch-rules', label: 'Branch rules', icon: GitBranch },
    ],
  },
  {
    label: 'Automation',
    items: [
      { id: 'ai', label: 'AI defaults', icon: Sparkles },
      { id: 'autopilot', label: 'Autopilot', icon: Bot },
    ],
  },
  {
    label: 'Trust & data',
    items: [
      { id: 'integrity', label: 'Integrity', icon: ShieldCheck },
      { id: 'export', label: 'Export', icon: PackageOpen },
    ],
  },
  {
    label: '',
    items: [{ id: 'danger', label: 'Danger zone', icon: TriangleAlert }],
  },
];

const SECTION_IDS = PROJECT_SETTINGS_GROUPS.flatMap((group) => group.items.map((item) => item.id));

/** Lazy sections above a fragment may grow after the addressed section has
 * mounted. Follow their layout only until the first user interaction. */
function keepSectionInView(target: HTMLElement) {
  if (typeof ResizeObserver === 'undefined') return;
  const events = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;
  let top = target.offsetTop;
  const observer = new ResizeObserver(() => {
    if (document.activeElement !== target) return stop();
    // The first notification should not interrupt a smooth click scroll.
    if (target.offsetTop === top) return;
    top = target.offsetTop;
    target.scrollIntoView({ behavior: 'instant', block: 'start' });
  });
  function stop() {
    observer.disconnect();
    for (const name of events) document.removeEventListener(name, stop, true);
    target.removeEventListener('blur', stop);
  }
  // Deferred sections may replace the nodes that were being observed.
  if (target.parentElement) observer.observe(target.parentElement);
  for (let node = target.previousElementSibling; node; node = node.previousElementSibling)
    observer.observe(node);
  for (const name of events)
    document.addEventListener(name, stop, { capture: true, passive: true });
  target.addEventListener('blur', stop);
  return stop;
}

// A client-side revisit can concatenate the cached fragment with the new one.
// Only collapse repeats of a known Settings destination.
function requestedSection() {
  const [id, ...repeats] = window.location.hash.slice(1).split('#');
  if (!repeats.length) return id;
  if (!SECTION_IDS.includes(id) || repeats.some((fragment) => fragment !== id)) return '';
  window.history.replaceState(repositorySettingsHistoryData(), '', `#${id}`);
  return id;
}

function usePresentSections(preferred?: string) {
  const restoredSection = useRef(false);
  const [present, setPresent] = useState(() => new Set(SECTION_IDS));
  const stopTracking = useRef<(() => void) | undefined>(undefined);
  const focusSection = useCallback((target: HTMLElement, behavior: ScrollBehavior) => {
    stopTracking.current?.();
    target.scrollIntoView({ behavior, block: 'start' });
    target.focus({ preventScroll: true });
    stopTracking.current = keepSectionInView(target);
  }, []);
  useEffect(() => {
    const sync = () => {
      const next = SECTION_IDS.filter((id) => document.getElementById(id));
      // Fragments may point to a temporary section. Its lazy replacement has
      // the same id but a new DOM node, so wait for the actual destination.
      if (!restoredSection.current) {
        const id = requestedSection() || preferred || '';
        const target = next.includes(id) ? document.getElementById(id) : null;
        if (target && !target.querySelector('[data-settings-deferred]')) {
          restoredSection.current = true;
          focusSection(target, 'instant');
        }
      }
      setPresent((prev) =>
        prev.size === next.length && next.every((id) => prev.has(id)) ? prev : new Set(next)
      );
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [focusSection, preferred]);
  // Saving a new preference restarts the section observer. Keep tracking the
  // clicked target while the sections above it finish loading.
  useEffect(() => () => stopTracking.current?.(), []);
  return { present, restoredSection, focusSection };
}

function useActiveSection(present: Set<string>): string {
  const [active, setActive] = useState(SECTION_IDS[0]);
  useEffect(() => {
    let frame = 0;
    const sync = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const ids = SECTION_IDS.filter((id) => present.has(id));
        const line = window.innerHeight * 0.3;
        let current = ids[0];
        for (const id of ids) {
          const top = document.getElementById(id)?.getBoundingClientRect().top;
          if (top !== undefined && top <= line) current = id;
        }
        // Several short sections can share the same final scroll position.
        // Prefer the one being used, then an explicit link, while fully visible.
        const lastId = ids.at(-1);
        const lastRect = lastId ? document.getElementById(lastId)?.getBoundingClientRect() : null;
        if (lastId && lastRect && lastRect.top > 0 && lastRect.bottom <= window.innerHeight + 1) {
          current = lastId;
          const focused = document.activeElement?.closest('section[id]')?.id;
          const target = focused || window.location.hash.slice(1);
          const rect = ids.includes(target)
            ? document.getElementById(target)?.getBoundingClientRect()
            : null;
          if (rect && rect.top >= 0 && rect.bottom <= window.innerHeight + 1) current = target;
        }
        if (current) setActive(current);
      });
    };
    sync();
    // Settings scroll inside the project shell, so listen in the capture phase.
    document.addEventListener('scroll', sync, { capture: true, passive: true });
    // A navigation click at the bottom can move focus without scrolling.
    document.addEventListener('focusin', sync);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('scroll', sync, { capture: true });
      document.removeEventListener('focusin', sync);
    };
  }, [present]);
  return active;
}

export function ProjectSettingsNav({ projectId }: { projectId?: string }) {
  const section = useViewPreference({
    key: 't3x.settings.section',
    scope: projectId ? { projectId } : 'user',
    options: SECTION_IDS,
    defaultValue: SECTION_IDS[0],
  });
  const { present, restoredSection, focusSection } = usePresentSections(
    section.hasPreference ? section.value : undefined
  );
  const active = useActiveSection(present);
  const groups = PROJECT_SETTINGS_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => present.has(item.id)),
  })).filter((group) => group.items.length > 0);

  function navigateToSection(id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    section.select(id);
    restoredSection.current = !target.querySelector('[data-settings-deferred]');
    const reducedMotion =
      document.documentElement.dataset.reducedMotion === 'true' ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // A second smooth scroll near the end of the page can cancel the first
    // before either section is in place. Settle nearby destinations directly.
    const top = target.getBoundingClientRect().top;
    const nearby = top >= 0 && top < window.innerHeight;
    focusSection(target, reducedMotion || nearby ? 'instant' : 'smooth');
    window.history.replaceState(repositorySettingsHistoryData(), '', `#${id}`);
  }

  return (
    <>
      <label className={styles.mobile}>
        Settings section
        <select value={active} onChange={(event) => navigateToSection(event.target.value)}>
          {groups.map((group) => (
            <optgroup key={group.label || 'danger'} label={group.label || 'Danger zone'}>
              {group.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <nav aria-label="Settings sections" className={styles.desktop}>
        {groups.map((group) => (
          <div className={styles.group} key={group.label || 'danger'}>
            {group.label ? <p className={styles.groupTitle}>{group.label}</p> : null}
            {group.items.map(({ icon: Icon, id, label }) => {
              const selected = active === id;
              const danger = id === 'danger';
              return (
                <a
                  aria-current={selected ? 'true' : undefined}
                  className={cn(styles.link, selected && styles.active, danger && styles.danger)}
                  href={`#${id}`}
                  draggable={false}
                  key={id}
                  onClick={(event) => {
                    if (
                      event.defaultPrevented ||
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return;
                    }
                    event.preventDefault();
                    navigateToSection(id);
                  }}
                >
                  <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  {label}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
    </>
  );
}
