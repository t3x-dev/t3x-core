import type { WorkspaceAuthoringView } from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { type ValidationResult, validateTree, type YSchema } from '@t3x-dev/yschema';
import { pathNames } from './draftFiles';
import type { ProjectFiles } from './projectFiles';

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

const issues = ({ errors, gaps }: ValidationResult) =>
  [...errors, ...gaps].map(({ path, message }) => ({ path: String(path), message }));

/** Few people read a pattern. The schema itself still shows it. */
const plain = (message: string) =>
  message.replace(/ must match [\s\S]+$/, ' is not written the way the schema asks.');

/** Why dropped files would stop a commit under the schema in use, by the path of each file. */
export function filesThatDoNotFit(
  files: readonly { path: string; value: unknown }[],
  project: Pick<ProjectFiles, 'document' | 'wrap'>,
  schema: WorkspaceAuthoringView['currentSchema'],
  /** Also what was wrong before. */
  all = false
): Map<string, string> {
  const found = new Map<string, string>();
  if (schema?.status !== 'bound' || !files.length) return found;
  const definition = schema.definition as unknown as YSchema;
  // The content sits inside one name. Most schemas describe what is inside that name.
  const inside = (document: unknown) => {
    const whole = project.wrap(document);
    const [root, ...more] = isMapping(whole) ? Object.keys(whole) : [];
    const named = root !== undefined && !more.length && !Object.hasOwn(definition.nodes, root);
    return { tree: named ? (whole as Mapping)[root] : whole, prefix: named ? `${root}/` : '' };
  };
  const check = (tree: unknown) =>
    issues(validateTree({ schema: definition, tree: (tree ?? {}) as YValue }));
  try {
    const known = new Set(
      (all ? [] : check(inside(project.document).tree)).map(({ path, message }) => path + message)
    );
    const next = files.reduce(
      (content, { path, value }) => placed(content, pathNames(path), value),
      project.document
    );
    const { tree, prefix } = inside(next);
    const problems = check(tree).filter(({ path, message }) => !known.has(path + message));
    const wrapped = Object.keys(project.wrap({}) as object)[0];
    for (const file of files) {
      const whole = wrapped === undefined ? file.path : `${wrapped}/${file.path}`;
      const path = whole.startsWith(prefix) ? whole.slice(prefix.length) : whole;
      const issue = problems.find((item) => item.path === path || item.path.startsWith(`${path}/`));
      if (issue) found.set(file.path, plain(issue.message.replaceAll(`${path}/`, '')));
    }
  } catch {
    // The review checks the same schema on the server and says what is wrong.
  }
  return found;
}

/** A T3X schema definition. In the content it is an ordinary file, never the schema in use. */
export const isSchemaFile = (value: unknown) =>
  isMapping(value) && Object.hasOwn(value, 'yschema') && isMapping(value.nodes);
