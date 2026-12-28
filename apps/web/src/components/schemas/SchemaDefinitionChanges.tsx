'use client';

import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ReviewChangeList } from '@/components/workspaces/ReviewChangeList';
import type { SchemaDefinition } from '@/domain/schemas/schemaFieldEditing';
import {
  type ReviewComparisonRow,
  reviewChangedFields,
} from '@/domain/workspaces/reviewComparison';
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
  const rows = useMemo(() => fields ?? reviewChangedFields(before, after), [fields, before, after]);
  const query = search.trim().toLowerCase();
  const visible = query ? rows.filter((r) => r.node.path.toLowerCase().includes(query)) : rows;
  if (!rows.length) return <p className={s.empty}>No changes between these definitions.</p>;
  return (
    <div className={s.results}>
      <div className={s.filters}>
        <span>
          {visible.length}
          {query ? ' of ' + rows.length : ''} {rows.length === 1 ? 'changed path' : 'changed paths'}
        </span>
        <label>
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            aria-label="Filter changed paths"
            placeholder="Filter paths…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>
      {visible.length ? (
        <ReviewChangeList
          key={label}
          label="Schema changes"
          changes={visible.map((row) => ({
            path: row.node.path,
            kind: row.kind === 'added' || row.kind === 'removed' ? row.kind : 'edited',
            before: row.before?.value,
            after: row.after?.value,
          }))}
          versionLabel={label}
        />
      ) : (
        <p className={s.empty}>
          No matching paths.{' '}
          <button type="button" onClick={() => setSearch('')}>
            Clear filter
          </button>
        </p>
      )}
    </div>
  );
}
