import { type AnyDB, DraftAuthoringConflictError, missingStateFiles } from '@t3x-dev/storage';
import { looksLikeFileReference, parseFileReference } from '@t3x-dev/yschema';

/** Content names a picture that this project does not have, or writes its reference wrongly. */
export class UnknownStateFileError extends DraftAuthoringConflictError {
  constructor(name?: string) {
    super(
      name
        ? `The picture "${name}" is not in this project. Add the picture itself, then use the reference that T3X gives.`
        : 'This picture reference cannot be read. Add the picture itself, then use the reference that T3X gives.'
    );
    this.name = 'UnknownStateFileError';
  }
}

/** Every file that a document names, by SHA-256. */
export function namedStateFiles(document: unknown): Map<string, string> {
  const files = new Map<string, string>();
  const read = (value: unknown): void => {
    if (looksLikeFileReference(value)) {
      const file = parseFileReference(value);
      if (!file) throw new UnknownStateFileError();
      files.set(file.sha256, file.name);
    } else if (value !== null && typeof value === 'object') Object.values(value).forEach(read);
  };
  read(document);
  return files;
}

/** A Schema has no database, so whether a file really exists is checked where content is saved. */
export async function assertStateFilesExist(
  db: AnyDB,
  projectId: string,
  document: unknown
): Promise<void> {
  const files = namedStateFiles(document);
  const [missing] = await missingStateFiles(db, projectId, [...files.keys()]);
  if (missing) throw new UnknownStateFileError(files.get(missing));
}
