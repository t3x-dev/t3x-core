import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { type ValidationResult, validateTree, type YSchema } from '@t3x-dev/yschema';
import { pathNames } from './draftFiles';
import type { DraftYValue } from './draftStructure';
import type { ProjectFiles } from './projectFiles';
import { withField } from './valueEditing';

type Mapping = Record<string, unknown>;
const isMapping = (value: unknown): value is Mapping =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** The same content with one value at a path. Nothing that is already there is changed. */
function placed(content: unknown, keys: readonly string[], value: unknown): unknown {
  const [key, ...rest] = keys;
  if (key === undefined) return value;
  const mapping = isMapping(content) ? content : {};
  return { ...mapping, [key]: placed(mapping[key], rest, value) };
}

const places = (found: readonly { path: string; message: string }[]) =>
  found.map(({ path, message }) => ({ path: String(path), message }));
const issues = ({ errors, gaps }: ValidationResult) => places([...errors, ...gaps]);
/** What only warns. A field that the schema does not name is allowed, so it is no warning. */
const warnings = (result: ValidationResult) =>
  places((result.warnings ?? []).filter(({ code }) => code !== 'UNDECLARED_FIELD'));

/** Few people read a pattern. The schema itself still shows it. */
const plain = (message: string) =>
  message.replace(/ must match [\s\S]+$/, ' is not written the way the schema asks.');

type Schema = WorkspaceAuthoringView['currentSchema'];
type Content = Pick<ProjectFiles, 'document' | 'wrap'>;

/** What the review would say about the content of a project, by the path on the page. */
function checker(project: Content, schema: Schema) {
  if (schema?.status !== 'bound') return null;
  const definition = schema.definition as unknown as YSchema;
  const wrapped = Object.keys(project.wrap({}) as object)[0];
  return {
    check(document: unknown, read = issues) {
      const whole = project.wrap(document);
      const [root, ...more] = isMapping(whole) ? Object.keys(whole) : [];
      // The content sits inside one name. Most schemas describe what is inside that name.
      const inside = root !== undefined && !more.length && !Object.hasOwn(definition.nodes, root);
      const tree = inside ? (whole as Mapping)[root] : whole;
      return {
        prefix: inside ? `${root}/` : '',
        problems: read(validateTree({ schema: definition, tree: (tree ?? {}) as YValue })),
      };
    },
    /** The first problem at a path or below it. */
    at({ prefix, problems }: { prefix: string; problems: ReturnType<typeof issues> }, at: string) {
      const whole = wrapped === undefined ? at : `${wrapped}/${at}`;
      const path = whole.startsWith(prefix) ? whole.slice(prefix.length) : whole;
      const issue = problems.find((item) => item.path === path || item.path.startsWith(`${path}/`));
      return issue && plain(issue.message.replaceAll(`${path}/`, ''));
    },
  };
}

/** Why dropped files would stop a commit under the schema in use, by the path of each file. */
export function filesThatDoNotFit(
  files: readonly { path: string; value: unknown }[],
  project: Content,
  schema: Schema
): Map<string, string> {
  const found = new Map<string, string>();
  try {
    const schemaCheck = files.length ? checker(project, schema) : null;
    if (!schemaCheck) return found;
    const known = new Set(
      schemaCheck.check(project.document).problems.map(({ path, message }) => path + message)
    );
    const next = files.reduce(
      (content, { path, value }) => placed(content, pathNames(path), value),
      project.document
    );
    const result = schemaCheck.check(next);
    result.problems = result.problems.filter(({ path, message }) => !known.has(path + message));
    for (const { path } of files) {
      const reason = schemaCheck.at(result, path);
      if (reason) found.set(path, reason);
    }
  } catch {
    // The review checks the same schema on the server and says what is wrong.
  }
  return found;
}

/** Why a project would no longer fit its schema after files moved or went away. */
export function contentThatDoesNotFit(
  next: unknown,
  project: Content,
  schema: Schema
): string | undefined {
  try {
    const schemaCheck = checker(project, schema);
    if (!schemaCheck) return undefined;
    const known = new Set(
      schemaCheck.check(project.document).problems.map(({ path, message }) => path + message)
    );
    const issue = schemaCheck
      .check(next)
      .problems.find(({ path, message }) => !known.has(path + message));
    return issue && plain(issue.message);
  } catch {
    return undefined;
  }
}

/** Why one value would stop a commit under the schema in use, or what it only warns about. */
export function valueThatDoesNotFit(
  keys: readonly string[],
  value: DraftYValue,
  project: Content,
  schema: Schema
): { stops?: string; warns?: string } {
  try {
    const schemaCheck = checker(project, schema);
    if (!schemaCheck) return {};
    const next = withField(project.document as DraftYValue, keys, value);
    const path = keys.join('/');
    return {
      stops: schemaCheck.at(schemaCheck.check(next), path),
      warns: schemaCheck.at(schemaCheck.check(next, warnings), path),
    };
  } catch {
    return {};
  }
}

/** A T3X schema definition. In the content it is an ordinary file, never the schema in use. */
export const isSchemaFile = (value: unknown) =>
  isMapping(value) && Object.hasOwn(value, 'yschema') && isMapping(value.nodes);
