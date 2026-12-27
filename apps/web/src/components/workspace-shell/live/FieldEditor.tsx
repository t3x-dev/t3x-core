import { Check, FilePenLine } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useId, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { stateValueType } from '@/domain/project/stateFieldTable';
import { draftSchemaHref, fieldAtBinding } from '@/domain/schemas/schemaReading';
import { authoringSemanticPath } from '@/domain/workspaces/authoringReview';
import type { ShellEdits } from '@/hooks/workspaces/useShellEdits';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { english } from '../copy';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './Editing.module.css';
import { LiveDraft } from './LiveDraft';
import ui from './RichMessage.module.css';

export const LiveEditing = createContext<
  (ShellEdits & { saving: ShellSave; open: (id: string | Tool) => void }) | null
>(null);
export function editorId(path: string) {
  return 'edit:' + encodeURIComponent(path);
}
function display(path: string) {
  return authoringSemanticPath(path) ?? path;
}

export function editTool(): Tool {
  return {
    id: 'edit',
    label: 'Edit content',
    tone: 'blue',
    icon: FilePenLine,
    entries: [{ section: 'common' }],
    render: () => <FieldList />,
  };
}

export function editTools(edits: ShellEdits): Tool[] {
  const tools: Tool[] = edits.canEdit ? [editTool()] : [];
  const paths = new Set([...(edits.canEdit ? edits.fields.keys() : []), ...edits.inputs.keys()]);
  for (const path of paths) {
    tools.push({
      id: editorId(path),
      label: 'Edit ' + display(path),
      fieldTab: { path: display(path), mode: 'edit', pending: edits.inputs.has(path) },
      tone: 'blue',
      icon: FilePenLine,
      closePrompt: () => {
        const state = edits.field(path);
        return state.dirty
          ? {
              description:
                'Apply this input to your working copy or discard it. The saved draft stays unchanged.',
              keepLabel: 'Keep editing',
              discardLabel: 'Discard input',
              onDiscard: () => edits.input(path),
              confirm: { label: 'Apply and close', disabled: !state.valid, onConfirm: state.apply },
            }
          : undefined;
      },
      render: () => <EditField path={path} />,
    });
  }
  return tools;
}

function FieldList() {
  const edits = useContext(LiveEditing)!;
  const [query, setQuery] = useState('');
  const fields = Array.from(edits.fields).filter(([path]) =>
    (display(path) + ' ' + path).toLowerCase().includes(query.trim().toLowerCase())
  );
  const position = useReadingPosition();
  return (
    <ToolCard>
      <div ref={position} className={ui.reader}>
        <div>
          <h2>
            <FilePenLine size={19} />
            Edit content
          </h2>
          <p className={ui.identity}>
            Working copy · {edits.view.basis.refName} · Based on Content r
            {edits.view.compositionRevision}
          </p>
          <input
            type="search"
            className={styles.input}
            aria-label="Find a field to edit"
            placeholder="Find a field to edit"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul className={styles.fields}>
            {fields.map(([path, value]) => {
              const label = display(path);
              const index = label.lastIndexOf('/');
              const parent = index > 0 ? label.slice(0, index) : '';
              const start = parent.lastIndexOf('/') + 1;
              const status = edits.inputs.has(path) ? 'Not applied' : stateValueType(value);
              return (
                <li key={path}>
                  <button
                    type="button"
                    onClick={() => edits.open(editorId(path))}
                    aria-label={label + ' ' + status}
                    title={label}
                  >
                    <bdi>{label.slice(index + 1) || label}</bdi>
                    <bdi>
                      <span className={styles.ancestors}>{parent.slice(0, start)}</span>
                      {parent.slice(start)}
                    </bdi>
                    <small>{status}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {fields.length === 0 && (
            <p>
              {edits.preview.error ??
                (query.trim()
                  ? 'No matching fields.'
                  : 'This draft has no fields to edit yet. Describe what you want to add in chat, then edit it here.')}
            </p>
          )}
        </div>
      </div>
    </ToolCard>
  );
}

function FieldDefinition({ path }: { path: string }) {
  const draft = useContext(LiveDraft);
  const pathname = usePathname();
  const binding = draft?.view.currentSchema;
  if (!draft || binding?.status !== 'bound' || !binding.schemaHash) return null;
  const { candidate, view } = draft;
  const field = authoringSemanticPath(path) ?? path;
  const row = fieldAtBinding(binding, field);
  const base = getCanonicalRepositoryPath(pathname) ?? getProjectIdRepoPath(candidate.projectId);
  return (
    <p className={ui.identity}>
      {row && (
        <>
          {typeof row.definition.type === 'string' ? row.definition.type : 'Node'} ·{' '}
          {row.required ? 'Required' : 'Optional'} ·{' '}
        </>
      )}
      <Link
        prefetch={false}
        className={ui.link}
        href={draftSchemaHref(
          base,
          candidate.targetBranch,
          candidate.id,
          view.workspaceRevision,
          binding.schemaHash,
          field,
          draft.stateEntry
        )}
      >
        View draft Schema
      </Link>
    </p>
  );
}

function EditField({ path }: { path: string }) {
  const edits = useContext(LiveEditing)!;
  const position = useReadingPosition();
  const inputId = useId();
  const field = edits.field(path);
  const control = {
    id: inputId,
    className: styles.input,
    value: field.raw,
    'aria-invalid': field.message && field.dirty ? true : undefined,
    'aria-describedby': field.message ? inputId + '-feedback' : undefined,
  };
  const [applied, setApplied] = useState(false);
  const change = (raw: string) => {
    setApplied(false);
    edits.input(path, raw);
  };
  const complex = typeof field.value === 'object';
  const format = complex ? 'JSON' : stateValueType(field.value);
  return (
    <ToolCard
      action={
        <div className={styles.actions}>
          <span>
            {field.dirty
              ? 'Not applied yet'
              : edits.items.length
                ? edits.items.length + ' unsaved'
                : edits.inputs.size
                  ? 'Other fields have unapplied input'
                  : 'No local changes'}
          </span>
          {edits.items.length > 0 && (
            <button type="button" className={ui.link} onClick={() => edits.open('save')}>
              Save changes
            </button>
          )}
          <button
            type="button"
            disabled={!field.valid}
            className={ui.primary}
            onClick={() => setApplied(field.apply())}
          >
            {english.applyToCopy}
          </button>
        </div>
      }
    >
      <div ref={position} className={ui.reader}>
        <div>
          <h2>
            <FilePenLine size={19} />
            Edit field
          </h2>
          <p className={ui.identity}>
            {edits.view.basis.refName} · Working copy · Content r{edits.view.compositionRevision}
          </p>
          <h3>{display(path)}</h3>
          {display(path) !== path && (
            <details>
              <summary>Full path</summary>
              <code>{path}</code>
            </details>
          )}
          <FieldDefinition path={path} />
          <div className={styles.preview}>
            <span>Current value</span>
            <StateValueReader value={field.value} compact />
          </div>
          <label className={styles.label} htmlFor={inputId}>
            New value · {format}
          </label>
          {typeof field.value === 'boolean' ? (
            <select {...control} onChange={(e) => change(e.target.value)}>
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : typeof field.value === 'number' ? (
            <input {...control} inputMode="decimal" onChange={(e) => change(e.target.value)} />
          ) : (
            <textarea
              {...control}
              rows={complex ? 10 : 4}
              onChange={(e) => change(e.target.value)}
            />
          )}
          {field.message ? (
            <p id={inputId + '-feedback'} role="alert">
              {field.dirty && 'Not applied. '}
              {field.message}
            </p>
          ) : applied && edits.items.some((item) => item.card.path === path) ? (
            <output className={styles.ok}>
              <Check size={15} />
              Applied to the working copy. The saved draft is unchanged.
            </output>
          ) : (
            <p className={ui.identity}>This edit stays local until you save it to the draft.</p>
          )}
        </div>
      </div>
    </ToolCard>
  );
}
