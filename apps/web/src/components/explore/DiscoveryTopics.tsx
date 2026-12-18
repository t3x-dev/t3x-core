import { ArrowRight, Layers } from 'lucide-react';
import styles from './ExploreExperience.module.css';

type Topic = { id: string; title: string };
function tagTopics(items?: { tags: string[] }[]): Topic[] {
  const tags = new Map<string, string>();
  for (const tag of items?.flatMap((item) => item.tags) ?? []) {
    const identity = tag.trim().toLowerCase();
    if (identity && !tags.has(identity)) tags.set(identity, tag);
  }
  return [...tags.values()].slice(0, 6).map((tag) => ({ id: tag, title: tag }));
}

export function DiscoveryTopics({
  schemas,
  projects,
  content,
  onSelect,
}: {
  schemas: Topic[];
  projects?: { tags: string[] }[];
  content?: { tags: string[] }[];
  onSelect: (updates: Record<string, string>) => void;
}) {
  const groups = [
    { type: 'schemas', label: 'Schema topics', key: 'collection', topics: schemas },
    { type: 'content', label: 'Content tags', key: 'contentTag', topics: tagTopics(content) },
    { type: 'projects', label: 'Project tags', key: 'projectTag', topics: tagTopics(projects) },
  ].filter((group) => group.topics.length);
  if (!groups.length) return null;
  return (
    <aside className={styles.collections} aria-label="Browse by topic">
      {groups.map((group) => (
        <section key={group.type}>
          <h2>{group.label}</h2>
          {group.topics.map((topic, index) => (
            <button
              type="button"
              key={topic.id}
              onClick={() => onSelect({ view: 'browse', type: group.type, [group.key]: topic.id })}
            >
              <span className={styles.topicIcon} data-tone={index % 4}>
                <Layers size={17} aria-hidden="true" />
              </span>
              <span>{topic.title}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          ))}
        </section>
      ))}
    </aside>
  );
}
