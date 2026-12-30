import { ArrowRight, Check, GitBranch, GitCommitHorizontal, Plus } from 'lucide-react';
import { useId, useRef } from 'react';
import { Key } from '@/components/shared/Key';
import { formatDate, relativeTime, shortHash } from '@/domain/format/formatters';
import {
  type useBranchHeadReader,
  useBranchHeadSummary,
} from '@/hooks/commits/useBranchHeadSummary';
import type { UseBranchesResult } from '@/hooks/shared/useBranches';
import { preventRepeatedActivation } from '../CardDecision';
import styles from './BranchCard.module.css';

interface ChoiceProps {
  name: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}

export function CreateBranchRow({
  name,
  branch,
  head,
  selected,
  disabled,
  onSelect,
}: ChoiceProps & { branch: string; head: string | null }) {
  return (
    <li>
      <button
        className={styles.create}
        type="button"
        aria-label={`Create ${name} from ${branch} and switch`}
        disabled={disabled}
        data-selected={selected || undefined}
        onKeyDown={preventRepeatedActivation}
        onClick={onSelect}
      >
        <Plus size={16} />
        <span className={styles.details}>
          <span className={styles.name}>
            Create <bdi>{name}</bdi>
          </span>
          <span className={styles.summary}>
            Start at <bdi>{branch}</bdi>
            {head && <code title={head}> · {shortHash(head)}</code>}
          </span>
        </span>
        {selected && <Key>↵</Key>}
      </button>
    </li>
  );
}

export function BranchRow({
  name,
  current,
  selected,
  disabled,
  inventory,
  readHead,
  onSelect,
}: ChoiceProps & {
  current: boolean;
  inventory: UseBranchesResult;
  readHead: ReturnType<typeof useBranchHeadReader>;
}) {
  const row = useRef<HTMLLIElement>(null);
  const description = useId();
  const head = inventory.branchHeads[name];
  const info = inventory.branchInfo[name];
  const commit = useBranchHeadSummary(row, readHead, head);
  const title =
    head === null
      ? info?.description || 'No commits yet'
      : !head || commit === null
        ? 'Commit details unavailable'
        : (commit?.title ?? 'Loading commit…');
  const timestamp = commit?.committedAt || info?.updatedAt;

  return (
    <li ref={row}>
      <button
        type="button"
        className={styles.row}
        aria-label={name}
        aria-describedby={description}
        aria-current={current || undefined}
        data-selected={selected || undefined}
        disabled={disabled || current}
        onClick={onSelect}
      >
        <GitBranch size={16} aria-hidden="true" />
        <span className={styles.details}>
          <span className={styles.name}>
            <bdi>{name}</bdi>
            {current ? (
              <small>
                <Check size={15} />
                Current
              </small>
            ) : (
              <ArrowRight size={15} />
            )}
          </span>
          <span className={styles.summary} id={description} title={title}>
            {title}
          </span>
          <span className={styles.meta}>
            {head && (
              <span title={head}>
                <GitCommitHorizontal size={15} />
                <code>{shortHash(head)}</code>
              </span>
            )}
            {head === null && info?.parent && (
              <span>
                From <bdi>{info.parent}</bdi>
              </span>
            )}
            {timestamp && Number.isFinite(Date.parse(timestamp)) && (
              <time dateTime={timestamp} title={formatDate(timestamp)}>
                {!commit?.committedAt && 'Updated '}
                {relativeTime(timestamp)}
              </time>
            )}
          </span>
        </span>
      </button>
    </li>
  );
}

// Repository tags are not exposed by the API. Keep examples out of the branch inventory.
