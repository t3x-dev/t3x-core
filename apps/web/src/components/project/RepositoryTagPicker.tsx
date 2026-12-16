'use client';

import { ChevronDown, Search, Tags } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  type RepositoryTagOption,
  repositoryTagKey,
  repositoryTagOptions,
  repositoryTagsByKey,
  toggleRepositoryTag,
} from '@/domain/project/repositoryTags';
import { useProjects } from '@/hooks/projects/useProjects';
import palette from '@/styles/management-palette.module.css';
import { cn } from '@/utils/cn';
import styles from './RepositoryControls.module.css';
import { RepositoryTag } from './RepositoryIdentity';

type ChoicesProps = {
  selected: string[];
  onChange: (tags: string[]) => void;
  query: string;
  maxSelected?: number;
};
function TagChoices({
  options,
  selected,
  onChange,
  query,
  maxSelected,
  partial = false,
}: ChoicesProps & { options: RepositoryTagOption[]; partial?: boolean }) {
  const selectedByKey = repositoryTagsByKey(selected);
  const search = repositoryTagKey(query);
  const visible = options.filter((option) => repositoryTagKey(option.name).includes(search));
  if (!visible.length)
    return (
      <p className={styles.panelEmpty}>
        {query ? 'No matching tags.' : 'No existing tags in this namespace yet.'}
      </p>
    );
  return (
    <fieldset aria-label="Available tags" className={styles.tagOptions}>
      {visible.map(({ name, count }) => (
        <label className={styles.tagOption} key={name}>
          <input
            type="checkbox"
            aria-label={name}
            checked={selectedByKey.has(repositoryTagKey(name))}
            disabled={
              !selectedByKey.has(repositoryTagKey(name)) &&
              maxSelected !== undefined &&
              selectedByKey.size >= maxSelected
            }
            onChange={() => onChange(toggleRepositoryTag(selected, name))}
          />
          <RepositoryTag name={name} />
          <span title={`${count} ${partial ? 'loaded repositories' : 'repositories'}`}>
            {count}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

export function NamespaceTagChoices({
  namespace,
  ...props
}: ChoicesProps & { namespace?: string }) {
  const { projects, loading, error, refresh, hasMore, loadMore } = useProjects(
    20,
    namespace,
    'on-demand',
    { tagSearch: props.query }
  );
  return (
    <>
      {(projects.length > 0 || (!loading && !error)) && (
        <TagChoices {...props} options={repositoryTagOptions(projects)} partial={hasMore} />
      )}
      {loading && <output className={styles.panelEmpty}>Loading tags…</output>}
      {error && (
        <div role="alert" className={styles.panelError}>
          Couldn&apos;t load tags.{' '}
          <Button
            type="button"
            variant="outline"
            onClick={() => void (hasMore ? loadMore() : refresh())}
          >
            Retry
          </Button>
        </div>
      )}
      {hasMore && !error && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={loading}
          onClick={() => void loadMore()}
        >
          Load more repositories
        </Button>
      )}
    </>
  );
}

export function RepositoryTagPicker({
  selected,
  onChange,
  options = [],
  namespace,
  disabled,
  className,
  loading,
  onOpenChange,
  remoteSearch = false,
}: {
  selected: string[];
  onChange: (tags: string[]) => void;
  options?: RepositoryTagOption[];
  namespace?: string;
  disabled?: boolean;
  className?: string;
  loading?: boolean;
  onOpenChange?: (open: boolean) => void;
  remoteSearch?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const editing = namespace !== undefined;
  const label = editing ? 'Choose existing tags' : 'Filter by tags';
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
        if (!next) setQuery('');
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label={label}
          disabled={disabled}
          className={cn(styles.tagTrigger, className)}
        >
          <Tags aria-hidden="true" size={16} />
          {editing ? 'Choose existing' : selected.length ? 'Tags' : 'All tags'}
          {!editing && selected.length > 0 && (
            <span className={styles.tagCount}>{selected.length}</span>
          )}
          <ChevronDown aria-hidden="true" size={14} />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={label} className={cn(palette.scope, styles.tagPanel)}>
        <div className={styles.panelHeader}>
          <h3>{editing ? 'Existing tags' : 'Filter by tags'}</h3>
          <button type="button" disabled={!selected.length} onClick={() => onChange([])}>
            Clear tags
          </button>
        </div>
        <div className={styles.panelSearch}>
          <Search aria-hidden="true" size={16} />
          <Input
            type="search"
            aria-label="Search tags"
            placeholder="Search tags…"
            maxLength={64}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {open &&
          (editing || remoteSearch ? (
            <NamespaceTagChoices
              key={namespace}
              namespace={namespace}
              selected={selected}
              onChange={onChange}
              query={query}
              maxSelected={32}
            />
          ) : loading ? (
            <output className={styles.panelEmpty}>Loading tags…</output>
          ) : (
            <TagChoices selected={selected} onChange={onChange} query={query} options={options} />
          ))}
        <div className={styles.panelFooter}>
          <span>
            {editing ? 'Choose tags or add your own below.' : 'Matches any selected tag.'}
          </span>
          <span>{selected.length} selected</span>
        </div>
      </PopoverContent>
    </Popover>
  );
}
