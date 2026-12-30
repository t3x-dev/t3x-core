const hidden = (name: string) => name.startsWith('.') || name === 'node_modules';

/** Every file inside what was dropped, with its path. Hidden folders are skipped. */
export async function readDroppedEntries(
  transfer: DataTransfer
): Promise<{ path: string; file: File }[]> {
  // Entries are only readable during the drop event, so take them all before waiting.
  const loose: { path: string; file: File }[] = [];
  const entries = [...transfer.items].flatMap((item) => {
    const entry = item.webkitGetAsEntry();
    const file = entry ? null : item.getAsFile();
    if (file && !hidden(file.name)) loose.push({ path: file.name, file });
    return entry ?? [];
  });
  const walk = async (entry: FileSystemEntry, parent: string) => {
    if (hidden(entry.name)) return [];
    const path = `${parent}${entry.name}`;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject)
      );
      return [{ path, file }];
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const children: FileSystemEntry[] = [];
    // A browser returns at most about 100 entries at a time.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject)
      );
      if (!batch.length) break;
      children.push(...batch);
    }
    const nested: { path: string; file: File }[][] = [];
    for (const child of children) nested.push(await walk(child, `${path}/`));
    return nested.flat();
  };
  const found = loose;
  for (const entry of entries) found.push(...(await walk(entry, '')));
  return found;
}
