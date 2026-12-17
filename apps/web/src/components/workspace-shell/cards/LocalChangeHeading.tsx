import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ContentSnapshot } from '@/domain/workspace-shell/content';

export function LocalChangeHeading({
  icon: Icon,
  title,
  work,
  children,
}: {
  icon: LucideIcon;
  title: string;
  work: ContentSnapshot;
  children: ReactNode;
}) {
  return (
    <header>
      <h2>
        <Icon size={21} data-tone="blue" />
        {title}
      </h2>
      <details>
        <summary>
          {work.name} · {work.path}
        </summary>
        <p>
          {work.project} / {work.branch} / {work.workspace}
        </p>
        <p>对象标识 {work.objectId}</p>
      </details>
      <p>{children}</p>
    </header>
  );
}
