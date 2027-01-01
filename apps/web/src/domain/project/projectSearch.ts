import { commitTitle, shortHash } from '@/domain/format/formatters';
import { readerWords, typeWords } from '@/domain/schemas/fieldWords';
import type { SchemaFieldRow } from '@/domain/schemas/schemaFieldEditing';
import { schemaLink } from '@/domain/schemas/schemaReading';
import { setSchemaSection } from '@/domain/schemas/schemaSections';
import type { ApiCommit } from '@/types/api';
import { historyCommitHref } from './objectLocation';
import { repositoryBranchHref } from './repoPath';
import {
  type ProjectReview,
  projectReviewHref,
  reviewChanges,
  reviewReference,
  reviewSummary,
} from './reviews';
import { isConfigFileName } from './stateDirectory';
import { buildStatePointRows, type StateTreeContent } from './stateViewModel';

export type SearchKind = 'page' | 'file' | 'value' | 'rule' | 'commit' | 'review';

export interface SearchEntry {
  id: string;
  kind: SearchKind;
  name: string;
  /** Where it is, such as the file and the group that hold a value. */
  place?: string;
  /** What it holds. */
  value?: string;
  /** Other words that find it. They are not shown. */
  also?: string;
  time?: string;
  href: string;
}

export interface SearchGroup {
  kind: SearchKind;
  entries: SearchEntry[];
}

/** Lower case, without accents, so "cafe" finds "Café". */
const plain = (text: string) =>
  text.normalize('NFKD').replace(/\p{M}/gu, '').normalize('NFKC').toLowerCase();

export const searchWords = (query: string) => plain(query).split(/\s+/).filter(Boolean);

/** A name that says the words comes first, then the place, then what it holds. */
function rank(entry: SearchEntry, words: readonly string[]) {
  const name = plain(entry.name);
  const all = [name, plain(entry.place ?? ''), plain(entry.value ?? ''), plain(entry.also ?? '')];
  if (!words.every((word) => all.some((text) => text.includes(word)))) return undefined;
  const whole = words.join(' ');
  if (name === whole) return 0;
  if (name.startsWith(whole)) return 1;
  if (words.every((word) => name.includes(word))) return 2;
  return words.some((word) => name.includes(word)) ? 3 : 4;
}

const ORDER: readonly SearchKind[] = ['page', 'file', 'value', 'rule', 'review', 'commit'];

export function searchProject(entries: readonly SearchEntry[], query: string): SearchGroup[] {
  const words = searchWords(query);
  if (!words.length) return [];
  const found = entries.flatMap((entry) => {
    const place = rank(entry, words);
    return place === undefined ? [] : [{ entry, place }];
  });
  // The sort is stable, so equal results keep the order of the project.
  found.sort((a, b) => a.place - b.place);
  return ORDER.flatMap((kind) => {
    const own = found.filter(({ entry }) => entry.kind === kind).map(({ entry }) => entry);
    return own.length ? [{ kind, entries: own }] : [];
  });
}

/** The part of a long text around the first word that was found. */
export function excerpt(text: string, query: string, before = 32) {
  const line = text.replace(/\s+/g, ' ').trim();
  const at = Math.min(
    ...searchWords(query)
      .map((word) => plain(line).indexOf(word))
      .filter((index) => index >= 0)
  );
  if (!Number.isFinite(at) || at <= before) return line;
  const start = line.lastIndexOf(' ', at - before / 2);
  return `…${line.slice(start < 0 ? at - before / 2 : start + 1)}`;
}

const itemName = (row: { item?: number; key: string }) =>
  row.item === undefined ? row.key : `Item ${row.item}`;

/** Every file, folder and value of one version. */
export function stateEntries(content: StateTreeContent, base: string, branch: string) {
  const names: string[] = [];
  let file: number | undefined;
  const rows = buildStatePointRows(content);
  const wrapped = rows.filter(({ depth }) => depth === 0).length === 1;
  return rows.flatMap((row): SearchEntry[] => {
    names.length = row.depth;
    // The schema keeps the whole document under one name. A person never made that folder.
    if (wrapped && row.depth === 0 && row.key === content.schemaRoot) {
      names.push('');
      return [];
    }
    names.push(itemName(row));
    if (file !== undefined && row.depth <= file) file = undefined;
    const isFile = file === undefined && isConfigFileName(row.key);
    if (isFile) file = row.depth;
    return [
      {
        id: `state:${row.id}`,
        kind: isFile ? 'file' : 'value',
        name: itemName(row),
        place: names.slice(0, -1).filter(Boolean).join(' › '),
        value: row.expandable ? undefined : row.value,
        href: repositoryBranchHref(
          base,
          '',
          branch,
          new URLSearchParams({ view: 'structure', field: row.id })
        ),
      },
    ];
  });
}

export function ruleEntries(rows: readonly SchemaFieldRow[], base: string, branch: string) {
  return rows.map((row): SearchEntry => {
    const params = new URLSearchParams({ definitionField: row.semanticPath });
    setSchemaSection(params, 'Structure');
    const about = row.definition.description;
    return {
      id: `rule:${row.path}`,
      kind: 'rule',
      name: row.name,
      place: row.semanticPath.split('/').slice(0, -1).join(' › '),
      value: typeof about === 'string' && about ? about : typeWords(row),
      also: readerWords(row).join(' '),
      href: schemaLink(base, branch, params),
    };
  });
}

export function commitEntries(commits: readonly ApiCommit[], historyHref: string) {
  return commits.map(
    (commit): SearchEntry => ({
      id: `commit:${commit.hash}`,
      kind: 'commit',
      name: commitTitle(commit.message, undefined, commit.changed_paths),
      place: commit.address_number ? `#${commit.address_number}` : shortHash(commit.hash),
      also: `${commit.hash} ${shortHash(commit.hash)}`,
      time: commit.committed_at,
      href: historyCommitHref(historyHref, commit),
    })
  );
}

export function reviewEntries(
  reviews: readonly ProjectReview[],
  projectId: string,
  repositoryPath: string
) {
  return reviews.map((review): SearchEntry => {
    const { name, value } = reviewSummary(review, reviewChanges(review));
    return {
      id: `review:${review.id}`,
      kind: 'review',
      name,
      place: reviewReference(review),
      value,
      time: review.updated_at,
      href: projectReviewHref(projectId, review, repositoryPath),
    };
  });
}
