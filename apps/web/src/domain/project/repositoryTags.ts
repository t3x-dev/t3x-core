export type RepositoryTagOption = { name: string; count: number };

export function repositoryTagKey(tag: string) {
  return tag.trim().toLowerCase();
}

/** Historical profiles may contain several spellings of the same tag. */
export function repositoryTagsByKey(tags: readonly string[]) {
  const byKey = new Map<string, string>();
  for (const tag of tags) {
    const key = repositoryTagKey(tag);
    if (key && !byKey.has(key)) byKey.set(key, tag.trim());
  }
  return byKey;
}

export function toggleRepositoryTag(selected: readonly string[], name: string) {
  const tags = repositoryTagsByKey(selected);
  const key = repositoryTagKey(name);
  if (key && !tags.delete(key)) tags.set(key, name.trim());
  return [...tags.values()];
}

export function repositoryTagOptions(
  projects: readonly { repository_profile?: { tags: string[] } }[]
): RepositoryTagOption[] {
  const options = new Map<string, RepositoryTagOption>();
  for (const project of projects) {
    for (const [key, name] of repositoryTagsByKey(project.repository_profile?.tags ?? [])) {
      const option = options.get(key);
      if (option) option.count++;
      else options.set(key, { name, count: 1 });
    }
  }
  return [...options.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
