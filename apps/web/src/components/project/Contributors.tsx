'use client';

import { Person } from '@/components/shared/Person';
import { useCommunityContributions } from '@/hooks/projects/useCommunityContributions';
import { RecentWork } from './CollaboratorList';
import styles from './ProjectCommunityTab.module.css';

/** The people and apps behind the latest work, for somebody who may not read the invitations. */
export function Contributors({ projectId, pathname }: { projectId: string; pathname: string }) {
  const { records, loading, failed } = useCommunityContributions(projectId, pathname, true);
  return (
    <section aria-labelledby="community-contributors-title" className={styles.collaborators}>
      <div className={styles.headingRow}>
        <h3 id="community-contributors-title">Contributors</h3>
      </div>
      {failed.length > 0 && (
        <p className={styles.message} role="alert">
          Could not load {failed.join(' or ')}.
        </p>
      )}
      {!records.size && !failed.length && (
        <p className={styles.message}>{loading ? 'Loading contributors…' : 'No work yet.'}</p>
      )}
      {records.size > 0 && (
        <table className={styles.people} aria-label="Contributors">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Recent contributions</th>
            </tr>
          </thead>
          <tbody>
            {[...records].map(([key, items]) => {
              const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
              return (
                <tr key={key}>
                  <th scope="row">
                    <Person
                      id={kind === 'human' ? `user:${id}` : `${kind}:api-key:${id}`}
                      projectId={projectId}
                    />
                  </th>
                  <td>
                    <RecentWork items={items} loading={loading} failed={failed.length > 0} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
