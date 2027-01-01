'use client';

import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ReviewChangeList } from '@/components/workspaces/ReviewChangeList';
import { schemaFieldChanges } from '@/domain/schemas/schemaChanges';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import type { ReviewComparisonRow } from '@/domain/workspaces/reviewComparison';
import s from './SchemaComparison.module.css';

export function SchemaDefinitionChanges({
  before,
  after,
  label,
  fields,
}: {
  before: SchemaDefinition;
  after: SchemaDefinition;
  label: string;
  fields?: ReviewComparisonRow[];
}) {
  const [search, setSearch] = useState('');
  const rows = useMemo(
    () =>
      fields?.map((row) => ({
        path: row.node.path,
        kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : ('edited' as const),
        before: row.before?.value,
        after: row.after?.value,
      })) ?? schemaFieldChanges(before, after),
    [fields, before, after]
  );
  const query = search.trim().toLowerCase();
  const visible = query ? rows.filter((r) => r.path.toLowerCase().includes(query)) : rows;
  if (!rows.length) return <p className={s.empty}>No changes</p>;
  return (
    <div className={s.results}>
      <div className={s.filters}>
        <span>
          {visible.length}
          {query ? ' of ' + rows.length : ''} {rows.length === 1 ? 'change' : 'changes'}
        </span>
        <label>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Find a change"
            placeholder="Find a change…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {visible.length ? (
        <ReviewChangeList
          rules
          key={label}
          label="Schema changes"
          changes={visible}
          versionLabel={label}
        />
      ) : (
        <p className={s.empty}>
          No matching changes.{' '}
          <button type="button" onClick={() => setSearch('')}>
            Clear filter
          </button>
        </p>
      )}
    </div>
  );
}
