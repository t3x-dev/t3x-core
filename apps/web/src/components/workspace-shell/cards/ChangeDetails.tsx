import { ArrowRight, ArrowUpRight, ChevronDown, Diff } from 'lucide-react';
import { useState } from 'react';
import type {
  ChangeComparison,
  FieldChange,
  FieldValue,
} from '@/domain/workspace-shell/changeComparison';
import { type ShellCopy, useShellCopy } from '../copy';
import { ToolCard } from '../ToolCard';
import { useReadingPosition } from '../useReadingPosition';
import styles from './ChangeDetails.module.css';

interface ChangeDetailsProps {
  comparison: ChangeComparison;
  historicalLocal?: boolean;
  newer?: { label: string; open: () => void };
  related?: { note?: string; links: { label: string; open: () => void }[] };
}

function versionName(
  copy: ShellCopy,
  comparison: ChangeComparison,
  side: 'from' | 'to',
  historicalLocal = false
) {
  const version = comparison[side];
  switch (version.kind) {
    case 'commit':
      return comparison.to.kind === 'commit'
        ? copy.commitName(version.id)
        : copy.baseName(version.id);
    case 'draft':
      return copy.savedVersion(version.revision);
    case 'local':
      return historicalLocal ? copy.initialCopy(version.id) : copy.unsavedCopy(version.id);
  }
}

function VersionHeading({ comparison, historicalLocal }: ChangeDetailsProps) {
  const copy = useShellCopy();
  const [expanded, setExpanded] = useState(false);
  const { name, path, project, workspace, branch, objectId, result } = comparison;
  const from = versionName(copy, comparison, 'from');
  const to = versionName(copy, comparison, 'to', historicalLocal);
  return (
    <header className={styles.heading}>
      <div className={styles.title}>
        <Diff size={22} data-tone="teal" aria-hidden="true" />
        <h2>{name}</h2>
        <code>{path}</code>
        {result.status === 'ready' && <span>{copy.fieldCount(result.changes.length)}</span>}
      </div>
      <div className={styles.range}>
        <span>{from}</span>
        <span>
          <ArrowRight size={17} aria-label={copy.to} />
          {to}
        </span>
      </div>
      <button
        type="button"
        className={styles.versions}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {copy.versionDetails} <ChevronDown size={16} />
      </button>
      {expanded && (
        <dl>
          <dt>{copy.projects}</dt>
          <dd>{project}</dd>
          <dt>{copy.branch}</dt>
          <dd>
            <code>{branch}</code>
          </dd>
          <dt>{copy.workspace}</dt>
          <dd>{workspace}</dd>
          <dt>{copy.objectId}</dt>
          <dd>
            <code>{objectId}</code>
          </dd>
          <dt>{copy.objectPath}</dt>
          <dd>
            <code>{path}</code>
          </dd>
          <dt>{copy.fromVersion}</dt>
          <dd>{from}</dd>
          <dt>{copy.toVersion}</dt>
          <dd>{to}</dd>
        </dl>
      )}
    </header>
  );
}

function formatValue(copy: ShellCopy, value: FieldValue | undefined, unit?: string) {
  if (value === undefined) return copy.missingField;
  if (value === null) return copy.nullValue;
  if (value === '') return copy.emptyString;
  if (typeof value === 'string') return JSON.stringify(value);
  return typeof value === 'number' && unit ? `${value} ${unit}` : String(value);
}

const marks = { added: '+', removed: '−', modified: '∼' };

function ChangeRow({ field, path }: { field: FieldChange; path: string }) {
  const copy = useShellCopy();
  const { before, after, label, unit } = field;
  const kind = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
  const symbol = marks[kind];
  const action = copy[kind];
  return (
    <details className={styles.row}>
      <summary className={styles.columns}>
        <span className={styles.field}>
          <span>
            {label}
            <ChevronDown size={14} />
          </span>
          <code>{field.key}</code>
        </span>
        <span data-kind={kind}>
          <span aria-hidden="true">{symbol}</span>
          {action}
        </span>
        <span className={styles.before}>
          <span className="sr-only">{copy.before}</span>
          {formatValue(copy, before, unit)}
        </span>
        <ArrowRight size={16} aria-hidden="true" />
        <span className={styles.after} data-absent={after === undefined}>
          <span className="sr-only">{copy.after}</span>
          {formatValue(copy, after, unit)}
        </span>
      </summary>
      <dl>
        <dt>{copy.fullPath}</dt>
        <dd>
          <code>
            {path}.{field.key}
          </code>
        </dd>
        <dt>{copy.before}</dt>
        <dd>
          <code>{JSON.stringify(before) ?? copy.missingField}</code>
        </dd>
        <dt>{copy.after}</dt>
        <dd>
          <code>{JSON.stringify(after) ?? copy.missingField}</code>
        </dd>
      </dl>
    </details>
  );
}

export function ChangeFields({ changes, path }: { changes: readonly FieldChange[]; path: string }) {
  const copy = useShellCopy();
  return (
    <>
      <div className={`${styles.columns} ${styles.labels}`} aria-hidden="true">
        <span>{copy.field}</span>
        <span>{copy.type}</span>
        <span>{copy.before}</span>
        <span>{copy.after}</span>
      </div>
      {changes.map((field) => (
        <ChangeRow key={field.key} field={field} path={path} />
      ))}
    </>
  );
}

export function ChangeDetails({ comparison, historicalLocal, newer, related }: ChangeDetailsProps) {
  const copy = useShellCopy();
  const reading = useReadingPosition();
  const { result, path } = comparison;
  return (
    <ToolCard>
      <div className={styles.reading} ref={reading}>
        <div>
          <VersionHeading comparison={comparison} historicalLocal={historicalLocal} />
          {newer && (
            <div className={styles.notice} aria-live="polite">
              {copy.newerDraft}
              <button type="button" onClick={newer.open}>
                {newer.label}
                <ArrowUpRight size={15} />
              </button>
            </div>
          )}
          {result.status === 'loading' && <output>{copy.loadingChanges}</output>}
          {result.status === 'unavailable' && (
            <output>
              {copy.cannotCompare(versionName(copy, comparison, result.missing, historicalLocal))}
            </output>
          )}
          {result.status === 'ready' && result.changes.length === 0 && (
            <output>{copy.noChanges}</output>
          )}
          {result.status === 'ready' && result.changes.length > 0 && (
            <ChangeFields changes={result.changes} path={path} />
          )}
          {related && (
            <div className={styles.related}>
              {related.note}
              {related.links.map((link) => (
                <button type="button" key={link.label} onClick={link.open}>
                  {link.label}
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </ToolCard>
  );
}
