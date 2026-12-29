'use client';

import { FileText } from 'lucide-react';
import { useMemo } from 'react';
import { displayName } from '@/domain/changes/changePresentation';
import { sectionName, valueText } from '@/domain/format/valueText';
import {
  buildStateDirectory,
  findStateFiles,
  type StateDirectoryEntry,
} from '@/domain/project/stateDirectory';
import {
  buildStatePointRows,
  indexStatePointValues,
  type StateTreeContent,
} from '@/domain/project/stateViewModel';
import styles from './NewProjectForm.module.css';

const FIRST_ROWS = 8;

/** What a new project will hold: its files by path, or its sections when it has no files. */
export function ProjectContents({
  content,
  empty,
}: {
  content: StateTreeContent;
  /** Only the structure is kept. */
  empty: boolean;
}) {
  const rows = useMemo(() => {
    const entries = buildStateDirectory(buildStatePointRows(content));
    const values = indexStatePointValues(content);
    const files = findStateFiles(entries, '');
    const shown: (StateDirectoryEntry & { filePath?: string })[] = files.length ? files : entries;
    return shown.map(({ row, name, filePath }) => {
      const value = values.get(row.path)?.value;
      return {
        id: row.id,
        file: filePath !== undefined,
        name: filePath ?? sectionName(name, value),
        // A file is known by what is inside it, a section by its values.
        value:
          filePath && value !== null && typeof value === 'object'
            ? Object.keys(value).map(displayName).join(', ')
            : valueText(value, name),
      };
    });
  }, [content]);
  return (
    <>
      <ul className={styles.contents} aria-label="What is inside">
        {rows.slice(0, FIRST_ROWS).map((row) => (
          <li key={row.id}>
            {row.file ? (
              <code>
                <FileText aria-hidden="true" /> {row.name}
              </code>
            ) : (
              <span>{row.name}</span>
            )}
            {empty ? <i>Empty</i> : <p>{row.value}</p>}
          </li>
        ))}
      </ul>
      <p className={styles.note}>
        {rows.length > FIRST_ROWS ? `And ${rows.length - FIRST_ROWS} more. ` : ''}
        {empty
          ? 'The structure, with nothing filled in.'
          : 'A finished example. Change anything you like.'}
      </p>
    </>
  );
}
