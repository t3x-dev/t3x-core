'use client';

import { useId } from 'react';
import { usePublicCatalogTags } from '@/hooks/explore/useExploreData';

type TagDraft = { tags: string[]; input: string };

export function normalizedTagDraft(value: TagDraft) {
  const seen = new Set<string>();
  return [...value.tags, value.input]
    .map((tag) => tag.trim())
    .filter((tag) => {
      const identity = tag.toLocaleLowerCase();
      if (!identity || seen.has(identity)) return false;
      seen.add(identity);
      return true;
    });
}

export function PublicCatalogTagsInput({
  type,
  value,
  onChange,
  maxCount,
  maxLength,
  disabled = false,
}: {
  type: 'schemas' | 'content';
  value: TagDraft;
  onChange: (next: TagDraft) => void;
  maxCount: number;
  maxLength: number;
  disabled?: boolean;
}) {
  const id = useId();
  const suggestions = usePublicCatalogTags(type, value.input, true);
  const tags = normalizedTagDraft(value);
  const valid = tags.length <= maxCount && tags.every((tag) => tag.length <= maxLength);
  function add() {
    if (valid) onChange({ tags, input: '' });
  }
  return (
    <div className="grid gap-2 text-sm">
      <label htmlFor={id}>Tags</label>
      {value.tags.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Selected tags">
          {value.tags.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                disabled={disabled}
                aria-label={`Remove ${tag}`}
                onClick={() =>
                  onChange({ ...value, tags: value.tags.filter((item) => item !== tag) })
                }
                className="rounded border border-[var(--stroke-divider)] px-2 py-1"
              >
                {tag} ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <input
          id={id}
          list={`${id}-suggestions`}
          value={value.input}
          disabled={disabled}
          maxLength={maxLength}
          placeholder="Choose or create a tag"
          onChange={(event) => onChange({ ...value, input: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229)
              return;
            event.preventDefault();
            add();
          }}
          className="min-w-0 flex-1 rounded border border-[var(--stroke-divider)] bg-[var(--surface-card)] px-3 py-2"
        />
        <datalist id={`${id}-suggestions`}>
          {(suggestions.data?.items ?? []).map((tag) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
        <button
          type="button"
          onClick={add}
          disabled={disabled || !value.input.trim() || !valid}
          className="rounded border border-[var(--stroke-divider)] px-3"
        >
          Add
        </button>
      </div>
      {!valid ? (
        <p role="alert">
          Use up to {maxCount} tags, each at most {maxLength} characters.
        </p>
      ) : null}
      {suggestions.error ? <p>Suggestions unavailable; you can still add a tag.</p> : null}
    </div>
  );
}
