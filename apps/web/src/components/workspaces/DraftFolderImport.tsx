'use client';

import { RepositoryReadmeSchema } from '@t3x-dev/api-client';
import { FolderUp } from 'lucide-react';
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import { isConfigFileName } from '@/domain/project/stateDirectory';
import {
  type DroppedFile,
  defaultFolder,
  type FileMoveQuestion,
  type FolderPlan,
  findReadme,
  planFolder,
  tooManyFileChanges,
} from '@/domain/workspaces/draftFiles';
import type { DraftYOp } from '@/domain/workspaces/draftStructure';
import { isSchemaFile } from '@/domain/workspaces/fileFit';
import { readDroppedEntries } from '@/utils/droppedFiles';
import styles from './DraftFolderImport.module.css';

export type FoundFiles = { path: string; file: File }[];

const LIST_LIMIT = 100;
const count = (value: number, one: string, many = `${one}s`) =>
  `${value.toLocaleString('en')} ${value === 1 ? one : many}`;

function planSummary(plan: FolderPlan) {
  const summary = [
    plan.added.length ? `add ${count(plan.added.length, 'file')}` : '',
    plan.moved.length ? `move ${count(plan.moved.length, 'file')}` : '',
    plan.changed.length ? `change ${count(plan.changed.length, 'file')}` : '',
  ]
    .filter(Boolean)
    .join(', ');
  return `${summary[0]!.toUpperCase()}${summary.slice(1)}`;
}

export function DraftFolderImport({
  document,
  rootKey,
  moves,
  blocked,
  pending,
  onAdd,
  onReadme,
  onSelectionChange,
  start,
  misfits,
}: {
  document: unknown;
  rootKey?: string;
  /** False where the project cannot record that a file moved. */
  moves?: boolean;
  blocked?: string;
  pending: boolean;
  onAdd: (operations: DraftYOp[], reason: string) => Promise<void>;
  /** Saves the README.md at the top of the folder as the README of the project. */
  onReadme?: (text: string) => Promise<void>;
  onSelectionChange: (selected: boolean) => void;
  /** Files that were already dropped or picked. New files alone are added without asking. */
  start?: { found: Promise<FoundFiles>; into?: string; fresh?: boolean };
  /** Files that would stop a commit under the schema in use, and why. */
  misfits?: (files: FolderPlan['values']) => ReadonlyMap<string, string>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<DroppedFile[] | null>(null);
  const [readme, setReadme] = useState<string>();
  const [skipped, setSkipped] = useState(0);
  const [folder, setFolder] = useState('');
  const [answers, setAnswers] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const plan = useMemo(
    () => (files ? planFolder({ files, document, folder, answers, moves }) : null),
    [files, document, folder, answers, moves]
  );

  const select = async (read: Promise<FoundFiles>) => {
    setReading(true);
    setError('');
    try {
      const found = await read;
      const config = found.filter(({ path }) => isConfigFileName(path));
      if (!config.length) {
        setError('No .yaml, .yml or .json files were found.');
        return;
      }
      const next = await Promise.all(
        config.map(async ({ path, file }) => ({ path, text: await file.text() }))
      );
      const place = defaultFolder(next, document, rootKey, start && (start.into ?? ''));
      // Only the README of the whole project, not that of a folder inside it.
      const top = place === defaultFolder([], document, rootKey);
      const introduction = top && onReadme ? findReadme(found) : undefined;
      const text = introduction && RepositoryReadmeSchema.safeParse(await introduction.file.text());
      const usable = text?.success && text.data.trim() ? text.data : undefined;
      setFiles(next);
      setReadme(usable);
      setSkipped(found.length - config.length - (usable ? 1 : 0));
      setFolder(place);
      setAnswers(new Map());
      onSelectionChange(true);
    } catch {
      setError('This folder could not be read. Try choosing it again.');
    } finally {
      setReading(false);
    }
  };
  const clear = () => {
    setFiles(null);
    setError('');
    onSelectionChange(false);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    void select(readDroppedEntries(event.dataTransfer));
  };

  const notes = useMemo(() => {
    const found = new Map(plan && misfits ? misfits(plan.values) : []);
    for (const [path, reason] of found) found.set(path, `This will stop the review. ${reason}`);
    for (const { path, value } of plan?.values ?? [])
      if (isSchemaFile(value))
        found.set(
          path,
          'This file describes a schema. It is added as a file, and the schema of the project stays the same.'
        );
    return found;
  }, [plan, misfits]);
  // A new file never replaces one that has the same name.
  const taken = start?.fresh && plan && !plan.added.length ? plan.values[0]?.path : undefined;
  const started = useRef(false);
  // The files are read once, when this opens.
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    void select(start.found);
  }, []);
  const add = async () => {
    if (!plan) return;
    setError('');
    try {
      if (readme) await onReadme?.(readme);
      await onAdd(plan.operations, planSummary(plan));
      clear();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The files could not be added.');
    }
  };
  const simple =
    plan &&
    !readme &&
    !skipped &&
    !notes.size &&
    !blocked &&
    !plan.questions.length &&
    !plan.problems.length &&
    !plan.changed.length &&
    plan.operations.length > 0 &&
    !tooManyFileChanges(plan);
  const added = useRef(false);
  // New files alone are added at once, one time.
  useEffect(() => {
    if (!start || !simple || added.current) return;
    added.current = true;
    void add();
  }, [simple]);

  if (!plan && start)
    return (
      <div className={styles.panel}>
        {error ? <p role="alert">{error}</p> : <output>Reading files…</output>}
      </div>
    );
  if (!plan)
    return (
      <div className={styles.panel}>
        {error ? <p role="alert">{error}</p> : null}
        <section
          aria-label="Drop a folder"
          className={styles.drop}
          data-over={over || undefined}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <FolderUp aria-hidden="true" />
          <strong>Drop a folder of YAML or JSON files</strong>
          <span>Folders and names stay as they are.</span>
          <button type="button" disabled={reading} onClick={() => input.current?.click()}>
            {reading ? 'Reading…' : 'Choose folder'}
          </button>
          <input
            ref={(element) => {
              input.current = element;
              element?.setAttribute('webkitdirectory', '');
            }}
            aria-label="Folder"
            hidden
            multiple
            type="file"
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])];
              event.target.value = '';
              if (chosen.length)
                void select(
                  Promise.resolve(
                    chosen
                      .map((file) => ({ path: file.webkitRelativePath || file.name, file }))
                      .filter(({ path }) => !/(?:^|\/)(?:\.|node_modules\/)/.test(path))
                  )
                );
            }}
          />
        </section>
        <p>
          Each file keeps its own history. Comments and formatting inside files are not kept, only
          their values.
        </p>
      </div>
    );

  const unanswered = plan.questions.filter(({ to }) => !answers.has(to));
  const answer = (questions: readonly FileMoveQuestion[], moved: boolean) =>
    setAnswers(new Map([...answers, ...questions.map(({ to }) => [to, moved] as const)]));
  const waiting = unanswered.length
    ? 'Answer the questions about moved files first.'
    : taken
      ? `The project already has ${taken}. Choose another name.`
      : tooManyFileChanges(plan)
        ? 'This is too many separate changes for one save. Drop fewer files at once.'
        : blocked;
  const asking = new Set(unanswered.map(({ to }) => to));
  const changes = new Map(
    plan.changed.map(({ path, values, removed }) => [
      path,
      [
        values ? `${count(values, 'value')} changed` : '',
        removed ? `${count(removed, 'value')} removed` : '',
      ]
        .filter(Boolean)
        .join(', '),
    ])
  );
  const rows = [
    ...(readme ? [{ path: 'README.md', tone: 'added', label: 'The README of the project' }] : []),
    ...plan.problems.map(({ path, reason }) => ({ path, tone: 'problem', label: reason })),
    ...plan.moved.map(({ from, to }) => ({
      path: to,
      tone: 'moved',
      label: [`Moved from ${from}`, changes.get(to)].filter(Boolean).join(' · '),
    })),
    ...plan.changed
      .filter(({ path }) => !plan.moved.some(({ to }) => to === path))
      .map(({ path }) => ({ path, tone: 'changed', label: changes.get(path)! })),
    ...plan.added
      .filter((path) => !asking.has(path))
      .map((path) => ({ path, tone: 'added', label: 'New' })),
  ];
  return (
    <div className={styles.panel}>
      <label className={styles.folder}>
        Add into
        <input
          value={folder}
          onChange={(event) => {
            setFolder(event.target.value);
            setAnswers(new Map());
          }}
        />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <div className={styles.scroll}>
        {unanswered.length ? (
          <section className={styles.questions} aria-label="Moved files">
            <h3>
              {unanswered.length === 1
                ? 'Was this file moved?'
                : `Were these ${count(unanswered.length, 'file')} moved?`}
            </h3>
            {unanswered.length > 1 ? (
              <div className={styles.choice}>
                <button type="button" onClick={() => answer(unanswered, true)}>
                  Yes, all of them
                </button>
                <button type="button" onClick={() => answer(unanswered, false)}>
                  No, all are new files
                </button>
              </div>
            ) : null}
            {unanswered.slice(0, LIST_LIMIT).map((question) => (
              <div key={question.to} className={styles.question}>
                <code>
                  {question.from}
                  <br />→ {question.to}
                </code>
                <div className={styles.choice}>
                  <button type="button" onClick={() => answer([question], true)}>
                    Yes, keep its history
                  </button>
                  <button type="button" onClick={() => answer([question], false)}>
                    No, it is a new file
                  </button>
                </div>
              </div>
            ))}
          </section>
        ) : null}
        <ul className={styles.files} aria-label="Files to add">
          {rows.slice(0, LIST_LIMIT).map((row) => (
            <li key={row.path} data-tone={row.tone}>
              <code>{row.path}</code>
              <span>{row.label}</span>
            </li>
          ))}
        </ul>
        <p>
          {[
            rows.length > LIST_LIMIT ? `${count(rows.length - LIST_LIMIT, 'more file')} below` : '',
            plan.unchanged ? `${count(plan.unchanged, 'file')} unchanged` : '',
            plan.untouched
              ? `${count(plan.untouched, 'project file')} not in this folder, left as ${plan.untouched === 1 ? 'it is' : 'they are'}`
              : '',
            skipped ? `${count(skipped, 'other file')} skipped` : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {notes.size ? (
        <section className={styles.questions} aria-label="Before you add them">
          {[...notes].slice(0, LIST_LIMIT).map(([path, note]) => (
            <p key={path}>
              <code>{path}</code>
              <br />
              {note}
            </p>
          ))}
        </section>
      ) : null}
      <div className={styles.end}>
        <output>
          {waiting ??
            (!plan.operations.length
              ? 'Nothing to add. The project already has these values.'
              : plan.problems.length
                ? `${count(plan.problems.length, 'file')} will be left out.`
                : '')}
        </output>
        <button type="button" disabled={pending} onClick={clear}>
          {taken ? 'Back' : 'Cancel'}
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={pending || Boolean(waiting) || !plan.operations.length}
          onClick={() => void add()}
        >
          {pending ? 'Adding…' : 'Add to Draft'}
        </button>
      </div>
    </div>
  );
}
