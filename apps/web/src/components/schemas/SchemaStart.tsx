'use client';

import {
  Blocks,
  Braces,
  CalendarDays,
  FilePenLine,
  FilePlus2,
  FolderOpen,
  GitFork,
  Library,
  ListChecks,
  ListTree,
  LockKeyhole,
  Text,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { StartChoice, StartRow } from '@/components/project/RepositoryStart';
import { repositoryBranchHref, workspaceShellLocation } from '@/domain/project/repoPath';
import { draftSchemaHref, schemaName } from '@/domain/schemas/schemaReading';
import type { SchemaSection } from '@/domain/schemas/schemaSections';
import type { useBranchSchema } from '@/hooks/schemas/useBranchSchema';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type { WorkspaceCandidate } from '@/types/workspaces';
import s from './SchemaReading.module.css';

const fields = [
  [Text, 'title', 'Text · Required', 'Write a test plan'],
  [UserRound, 'owner', 'Text', 'Robin'],
  [CalendarDays, 'due_date', 'Date', '2027-01-06'],
] as const;

function TaskExample() {
  const { value: content, select: setContent } = useViewPreference({
    key: 't3x.schema.example-content',
    options: [false, true],
    defaultValue: false,
  });
  return (
    <StartChoice icon={ListTree} title="Example · Task">
      <section className={s.example} aria-label="Task example">
        <header>
          <FolderOpen size={16} aria-hidden="true" /> <code>task</code>
          <div>
            <button type="button" aria-pressed={!content} onClick={() => setContent(false)}>
              Schema
            </button>
            <button type="button" aria-pressed={content} onClick={() => setContent(true)}>
              Content
            </button>
          </div>
        </header>
        <dl>
          {fields.map(([Icon, name, type, value]) => (
            <div key={name}>
              <dt>
                <Icon size={14} aria-hidden="true" />
                <code>{name}</code>
              </dt>
              <dd>{content ? value : type}</dd>
            </div>
          ))}
        </dl>
      </section>
    </StartChoice>
  );
}

export function SchemaStart({
  section,
  select,
  base,
  branch,
  workspace,
  status,
  studio,
  library,
  modules,
}: {
  section: SchemaSection;
  select: (tab: SchemaSection) => void;
  base: string;
  branch: string;
  workspace?: WorkspaceCandidate;
  status: ReturnType<typeof useBranchSchema>;
  studio?: string;
  library: string;
  modules: string;
}) {
  const { effective, candidate, hasCandidate } = status;
  if (!studio)
    return (
      <StartRow icon={LockKeyhole} title="No committed Schema">
        <Link href={repositoryBranchHref(base, '', branch)} prefetch={false}>
          Back to State
        </Link>
      </StartRow>
    );
  if (candidate && hasCandidate) {
    const name = candidate.draftPreview?.saved.schema?.name;
    return (
      <StartRow
        icon={FilePenLine}
        title={typeof name === 'string' && name.trim() ? name : 'Schema in progress'}
        detail={status.candidateDetail}
      >
        <button type="button" onClick={() => select('Changes')}>
          View changes
        </button>
        <Link href={studio} prefetch={false} data-primary>
          Continue editing
        </Link>
      </StartRow>
    );
  }
  if (
    workspace &&
    effective?.status === 'bound' &&
    effective.schemaHash &&
    workspace.revision !== undefined
  ) {
    return (
      <StartRow
        icon={Braces}
        title={schemaName(effective)}
        detail={'In use · Private draft r' + workspace.revision}
      >
        <Link
          href={draftSchemaHref(
            base,
            branch,
            workspace.id,
            workspace.revision,
            effective.schemaHash
          )}
          prefetch={false}
        >
          View draft Schema
        </Link>
        <button type="button" onClick={() => select('Versions')}>
          Versions
        </button>
        <Link href={workspaceShellLocation(base, branch)} prefetch={false} data-primary>
          Open Workspace
        </Link>
      </StartRow>
    );
  }
  if (workspace?.schemaBindings?.length)
    return (
      <StartRow icon={Braces} title="Workspace Schema" detail="Draft not prepared">
        <Link href={studio} prefetch={false} data-primary>
          Open Studio
        </Link>
      </StartRow>
    );
  if (section === 'Rules' || section === 'Relations')
    return (
      <StartRow
        icon={section === 'Rules' ? ListChecks : GitFork}
        title={section === 'Rules' ? 'No fields to check' : 'No nodes to connect'}
      >
        <button type="button" onClick={() => select('Structure')}>
          Go to Structure
        </button>
      </StartRow>
    );
  return (
    <section aria-label="Set up Schema">
      <StartChoice icon={FilePlus2} title="Blank Schema" action="Open Studio" href={studio} primary>
        Define the first node and its fields in Studio.
      </StartChoice>
      <StartChoice icon={Library} title="Published Schemas" action="Browse library" href={library}>
        Inspect a version in the library before importing it.
      </StartChoice>
      <StartChoice icon={Blocks} title="Reusable modules" action="Compose" href={modules}>
        Combine existing definitions and review any conflicts.
      </StartChoice>
      <TaskExample />
    </section>
  );
}
