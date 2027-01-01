import { Bot, Server, UserRound } from 'lucide-react';
import { Person } from '@/components/shared/Person';
import type { Collaborator } from '@/domain/project/community';
import { usePerson } from '@/hooks/accounts/useActorLabel';
import styles from './ProjectCommunityTab.module.css';

function Handle({ id }: { id: string }) {
  const { handle } = usePerson(`user:${id}`);
  return (
    handle && (
      <span>
        <Person id={`user:${id}`} name={handle} />
      </span>
    )
  );
}

export function CollaboratorIdentity({
  person,
  projectId,
}: {
  person: Collaborator;
  projectId: string;
}) {
  const { principal, name } = person;
  const Icon = principal.kind === 'agent' ? Bot : principal.kind === 'service' ? Server : UserRound;
  return (
    <div className={styles.identity}>
      <Icon size={16} aria-hidden="true" />
      <div>
        <strong>
          {name === principal.principal_id && principal.kind !== 'human' ? (
            // An app without a name of its own is named as it is beside its commits.
            <Person id={`${principal.kind}:api-key:${name}`} projectId={projectId} />
          ) : (
            name
          )}
        </strong>
        {principal.kind === 'human' && <Handle id={principal.principal_id} />}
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
