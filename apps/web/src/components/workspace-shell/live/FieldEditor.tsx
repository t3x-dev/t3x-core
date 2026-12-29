import { Check, FilePenLine, ImagePlus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useId, useState } from 'react';
import { StateValueReader } from '@/components/project/StateValueReader';
import { valueText } from '@/domain/format/valueText';
import { getCanonicalRepositoryPath, getProjectIdRepoPath } from '@/domain/project/repoPath';
import { stateValueType } from '@/domain/project/stateFieldTable';
import { draftSchemaHref, fieldAtBinding } from '@/domain/schemas/schemaReading';
import { FILE_FORMAT, statePicture } from '@/domain/statePicture';
import { authoringSemanticPath } from '@/domain/workspaces/authoringSemanticPath';
import { useAddPicture } from '@/hooks/projects/useAddPicture';
import type { ShellEdits } from '@/hooks/workspaces/useShellEdits';
import type { ShellSave } from '@/hooks/workspaces/useShellSave';
import { english } from '../copy';
import type { Tool } from '../shell';
import { ToolCard } from '../ToolCard';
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
      tone: 'blue',
      icon: FilePenLine,
      hold: true,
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
  return (
    <ToolCard title="Edit content">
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
          const text = valueText(value);
          const editing = edits.inputs.has(path);
          return (
            <li key={path}>
              <button
                type="button"
                onClick={() => edits.open(editorId(path))}
                aria-label={`${label} ${text}${editing ? ' Editing' : ''}`}
                title={label}
              >
                <bdi>{label.slice(index + 1) || label}</bdi>
                <bdi>{text}</bdi>
                <small>{editing ? 'Editing' : parent.slice(parent.lastIndexOf('/') + 1)}</small>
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

/** Whether this field may hold a picture, and whether it may hold anything else. */
function usePictureField(path: string): 'only' | 'also' | null {
  const binding = useContext(LiveDraft)?.view.currentSchema;
  const field = fieldAtBinding(binding, authoringSemanticPath(path) ?? path);
  if (field?.definition.format === FILE_FORMAT) return 'only';
  // A Schema that asks for text here would refuse the picture later.
  return field?.definition.type ? null : 'also';
}

function AddPicture({ replace, onAdded }: { replace: boolean; onAdded: (value: string) => void }) {
  const projectId = useContext(LiveDraft)?.candidate.projectId;
  const { add, adding, error } = useAddPicture(projectId, onAdded);
  return (
    <div className={styles.addPicture}>
      <label data-busy={adding || undefined}>
        <ImagePlus size={15} aria-hidden="true" />
        {adding ? 'Adding the picture…' : replace ? 'Choose another picture' : 'Add a picture'}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={adding}
          onChange={(event) => {
            void add(event.target.files?.[0]);
            // The same file can be chosen again after a problem.
            event.target.value = '';
          }}
        />
      </label>
      <small>PNG, JPEG or WebP, up to 2 MB. Location and camera details are removed.</small>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function EditField({ path }: { path: string }) {
  const edits = useContext(LiveEditing)!;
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
  const pictures = usePictureField(path);
  const holdsText = typeof field.value === 'string' || field.value === null;
  // An empty field reads its input as JSON, so the reference needs quotes there.
  const chosen = field.value === null ? field.raw.replace(/^"|"$/g, '') : field.raw;
  const picture = statePicture(chosen) !== null;
  const onlyPicture = holdsText && (picture || pictures === 'only');
  const complex = typeof field.value === 'object';
  const format = complex ? 'JSON' : stateValueType(field.value);
  return (
    <ToolCard
      title={display(path)}
      action={
        <button
          type="button"
          disabled={!field.valid}
          className={ui.primary}
          onClick={() => setApplied(field.apply())}
        >
          {english.applyToCopy}
        </button>
      }
      footer={
        (field.dirty || edits.items.length > 0) && (
          <>
            {field.dirty && (
              <button
                type="button"
                className={ui.link}
                onClick={() => {
                  setApplied(false);
                  edits.input(path);
                }}
              >
                Discard input
              </button>
            )}
            {edits.items.length > 0 && (
              <button type="button" className={ui.link} onClick={() => edits.open('save')}>
                View changes · {edits.items.length} not saved
              </button>
            )}
          </>
        )
      }
    >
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
      {holdsText && pictures && (
        <AddPicture
          replace={picture}
          onAdded={(value) => change(field.value === null ? JSON.stringify(value) : value)}
        />
      )}
      {picture && field.dirty && (
        <div className={styles.preview}>
          <span>New picture</span>
          <StateValueReader value={chosen} compact />
        </div>
      )}
      {picture && pictures === 'also' && (
        <button
          type="button"
          className={ui.link}
          onClick={() => change(field.value === null ? 'null' : '')}
        >
          Remove the picture
        </button>
      )}
      {!onlyPicture && (
        <label className={styles.label} htmlFor={inputId}>
          New value · {format}
        </label>
      )}
      {onlyPicture ? null : typeof field.value === 'boolean' ? (
        <select {...control} onChange={(e) => change(e.target.value)}>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      ) : typeof field.value === 'number' ? (
        <input {...control} inputMode="decimal" onChange={(e) => change(e.target.value)} />
      ) : (
        <textarea {...control} rows={complex ? 10 : 4} onChange={(e) => change(e.target.value)} />
      )}
      {field.message ? (
        <p id={inputId + '-feedback'} role="alert">
          {field.dirty && 'Not applied. '}
          {field.message}
        </p>
      ) : applied && edits.items.some((item) => item.card.path === path) ? (
        <output className={styles.ok}>
          <Check size={15} />
          Edit applied. Not saved to the draft yet.
        </output>
      ) : (
        <p className={ui.identity}>This edit stays local until you save it to the draft.</p>
      )}
    </ToolCard>
  );
}
