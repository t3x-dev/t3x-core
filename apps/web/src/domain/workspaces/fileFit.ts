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

/** Why dropped files would stop a commit under the schema in use, by the path of each file. */
export function filesThatDoNotFit(
  files: readonly { path: string; value: unknown }[],
  project: Pick<ProjectFiles, 'document' | 'wrap'>,
  schema: WorkspaceAuthoringView['currentSchema']
): Map<string, string> {
  const found = new Map<string, string>();
  if (schema?.status !== 'bound' || !files.length) return found;
  const check = (document: unknown) =>
    issues(
      validateTree({
        schema: schema.definition as unknown as YSchema,
        tree: project.wrap(document) as YValue,
      })
    );
  try {
    const known = new Set(check(project.document).map(({ path, message }) => path + message));
    const next = files.reduce(
      (content, { path, value }) => placed(content, pathNames(path), value),
      project.document
    );
    const root = Object.keys((project.wrap(null) as object | null) ?? {})[0];
    for (const { path, message } of check(next)) {
      if (known.has(path + message)) continue;
      const shown = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
      const file = files.find((item) => shown === item.path || shown.startsWith(`${item.path}/`));
      if (file && !found.has(file.path)) {
        const words = message.replaceAll(`${path}`, shown.slice(file.path.length + 1) || 'It');
        found.set(file.path, words);
      }
    }
  } catch {
    // The review checks the same schema on the server and says what is wrong.
  }
  return found;
}

/** A T3X schema definition. In the content it is an ordinary file, never the schema in use. */
export const isSchemaFile = (value: unknown) =>
  isMapping(value) &&
  ((typeof value.apiVersion === 'string' && value.apiVersion.startsWith('t3x.dev/yschema')) ||
    (typeof value.yschema === 'string' && isMapping(value.nodes)));
