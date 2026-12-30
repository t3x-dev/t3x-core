'use client';

import { ChevronDown, GitBranch } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ItemStatus } from '@/domain/format/itemStatus';
import s from './SchemaPage.module.css';

/** The one Schema page. Reading and editing differ only in what a row lets you do. */
export function SchemaPage({
  label,
  status,
  branch,
  action,
  menu,
  moreRef,
  hidden,
  children,
}: {
  label?: string;
  status?: ItemStatus;
  branch?: ReactNode;
  /** The one main button, with at most a quiet one before it. */
  action?: ReactNode;
  menu?: ReactNode;
  moreRef?: Ref<HTMLButtonElement>;
  hidden?: boolean;
  children: ReactNode;
}) {
  return (
    <main
      data-page-scroll
      className={s.scroll}
      data-draft={status ? '' : undefined}
      aria-label={label}
      hidden={hidden}
    >
      <div className={s.page}>
        <PageTitle
          title="Schema"
          status={status}
          action={
            <>
              {action}
              {menu && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      ref={moreRef}
                      variant="canvas-outline"
                      size="sm"
                      aria-label="More schema actions"
                    >
                      More <ChevronDown size={14} aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className={s.menu}>
                    {menu}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          }
        >
          {typeof branch === 'string' ? (
            <span className={s.branch}>
              <GitBranch size={14} aria-hidden="true" />
              {branch}
            </span>
          ) : (
            branch
          )}
        </PageTitle>
        {children}
      </div>
    </main>
  );
}
