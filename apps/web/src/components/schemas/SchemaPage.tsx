'use client';

import { ChevronDown, GitBranch } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { PageNumbers, PageTitle } from '@/components/page/PageLayout';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { ItemStatus } from '@/domain/format/itemStatus';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import s from './SchemaPage.module.css';

/** The one Schema page. Reading and editing differ only in what a row lets you do. */
export function SchemaPage({
  label,
  status,
  branch,
  action,
  menu,
  moreRef,
  numbers,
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
  numbers?: { rows: readonly SchemaFieldRow[]; rules: number };
  hidden?: boolean;
  children: ReactNode;
}) {
  const fields = numbers?.rows.filter((row) => row.kind === 'slot') ?? [];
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
        {numbers && numbers.rows.length > 0 && (
          <PageNumbers
            items={[
              { label: 'Sections', value: numbers.rows.length - fields.length },
              { label: 'Fields', value: fields.length },
              { label: 'Required', value: fields.filter((row) => row.required).length },
              { label: 'Rules', value: numbers.rules },
            ]}
          />
        )}
        {children}
      </div>
    </main>
  );
}
