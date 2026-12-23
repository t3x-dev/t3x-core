import { Bot, Server, UserRound } from 'lucide-react';
import type { Collaborator } from '@/domain/project/community';
import styles from './ProjectCommunityTab.module.css';

export function CollaboratorIdentity({ person }: { person: Collaborator }) {
  const { principal, name } = person;
  const Icon = principal.kind === 'agent' ? Bot : principal.kind === 'service' ? Server : UserRound;
  return (
    <div className={styles.identity}>
      <Icon size={16} aria-hidden="true" />
      <div>
        <strong>{name}</strong>
        {principal.kind !== 'human' && (
          <span>{principal.kind === 'agent' ? 'Agent' : 'Service'}</span>
        )}
        {person.duplicateName && name !== principal.principal_id && (
          <code>{principal.principal_id}</code>
        )}
      </div>
    </div>
  );
}
