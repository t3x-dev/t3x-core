'use client';
import { ArrowRight } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { usePublicCatalogTags } from '@/hooks/explore/useExploreData';
import styles from './DiscoverPage.module.css';

export function FilterInput({
  label,
  value,
  suggestionType,
  onApply,
}: {
  label: string;
  value: string;
  suggestionType?: 'schemas' | 'content' | 'projects';
  onApply: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [hintQuery, setHintQuery] = useState(value);
  const inputId = useId();
  const listId = useId();
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    const timeout = setTimeout(() => setHintQuery(draft), 180);
    return () => clearTimeout(timeout);
  }, [draft]);
  const suggestions = usePublicCatalogTags(
    suggestionType ?? 'schemas',
    hintQuery,
    Boolean(suggestionType)
  ).data?.items;
  return (
    <form
      className={styles.filter}
      onSubmit={(event) => {
        event.preventDefault();
        onApply(draft.trim());
      }}
    >
      <label htmlFor={inputId}>{label}</label>
      <div>
        <input
          id={inputId}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Any"
          list={suggestions?.length ? listId : undefined}
        />
        <button type="submit" aria-label={`Apply ${label.toLowerCase()}`}>
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
      {suggestions?.length ? (
        <datalist id={listId}>
          {suggestions.map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
      ) : null}
    </form>
  );
}
