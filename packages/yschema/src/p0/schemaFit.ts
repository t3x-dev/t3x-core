import type { YValue } from '@t3x-dev/yops';
import type { ValidationInput, ValidationResult, YSchemaPath } from './types';
import { relationEndpointMatches, validateTree } from './validateTree';

/** What a content still has to get. Everything else a check finds is in the content already. */
const MISSING_CODES: ReadonlySet<string> = new Set([
  'REQUIRED_NODE_MISSING',
  'REQUIRED_SLOT_MISSING',
  'REQUIRED_EVIDENCE_MISSING',
  'DEFAULT_REQUIRES_APPROVAL',
  'USER_CHOICE_REQUIRED',
  'USER_INPUT_REQUIRED',
  'REQUIRED_RELATION_MISSING',
]);

/** Whether an issue asks for something to be added, rather than for something to be changed. */
export const isMissingIssue = ({ code }: { code: string }): boolean => MISSING_CODES.has(code);

/** A link that the schema asks for, and the entries that it can connect. */
export interface MissingRelation {
  rule: string;
  type: string;
  from: string;
  to: string;
  fromChoices: YSchemaPath[];
  toChoices: YSchemaPath[];
}

export interface SchemaFitIssue {
  code: string;
  path: string;
  message: string;
  relation?: MissingRelation;
}

/** The one answer to "does this content fit the schema?". */
export interface SchemaFit {
  report: ValidationResult;
  /** What does not fit and has to change. */
  wrong: SchemaFitIssue[];
  /** Everything that is not there yet, also inside sections that are missing themselves. */
  missing: SchemaFitIssue[];
}

/** The most choices that are worth listing for one end of a link. */
const MAX_CHOICES = 200;
type Mapping = Record<string, YValue>;
const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

function withSection(tree: YValue, keys: readonly string[]): YValue {
  const [key, ...rest] = keys;
  if (key === undefined) return tree;
  const mapping = isMapping(tree) ? tree : {};
  const child = Object.hasOwn(mapping, key) ? mapping[key]! : {};
  return { ...mapping, [key]: withSection(child, rest) };
}

function sections(tree: YValue, parent = ''): YSchemaPath[] {
  if (!isMapping(tree)) return [];
  return Object.entries(tree).flatMap(([key, value]) => {
    if (!isMapping(value)) return [];
    const path = parent ? `${parent}/${key}` : key;
    return [path, ...sections(value, path)];
  });
}

/** Checks content against a schema, and sorts what it finds into "wrong" and "missing". */
export function checkSchemaFit(input: ValidationInput): SchemaFit {
  const report = validateTree(input);
  // The check stops at a section that is not there. What belongs in it is missing as well.
  let tree = input.tree as YValue;
  let gaps = report.gaps;
  const added: ValidationResult['gaps'] = [];
  for (;;) {
    const absent = gaps.filter(
      ({ code, path }) =>
        code === 'REQUIRED_NODE_MISSING' && !added.some((known) => known.path === path)
    );
    if (!absent.length) break;
    added.push(...absent);
    for (const { path } of absent) tree = withSection(tree, path.split('/'));
    gaps = validateTree({ ...input, tree }).gaps;
  }
  const inside = gaps.filter(({ code }) => code !== 'REQUIRED_NODE_MISSING');
  const all = [...added, ...inside];
  const plain = ({ code, path, message }: SchemaFitIssue): SchemaFitIssue => ({
    code,
    path,
    message,
  });
  const missing = all
    // Filling in what belongs in a section also makes the section.
    .filter(
      ({ code, path }) =>
        code !== 'REQUIRED_NODE_MISSING' || !all.some((other) => other.path.startsWith(`${path}/`))
    )
    .map(plain);
  const entries = sections(tree);
  const choices = (pattern: string) =>
    entries.filter((path) => relationEndpointMatches(pattern, path)).slice(0, MAX_CHOICES);
  for (const error of report.errors.filter(isMissingIssue)) {
    const details = error.details as Record<'ruleId' | 'relationType' | 'from' | 'to', string>;
    missing.push({
      ...plain(error),
      relation: {
        rule: details.ruleId,
        type: details.relationType,
        from: details.from,
        to: details.to,
        fromChoices: choices(details.from),
        toChoices: choices(details.to),
      },
    });
  }
  return {
    report,
    wrong: report.errors.filter((error) => !isMissingIssue(error)).map(plain),
    missing,
  };
}
