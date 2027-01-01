import Link from 'next/link';
import { composeActorLabel } from '@/domain/composePresentation';
import { usePerson } from '@/hooks/accounts/useActorLabel';
import styles from './Person.module.css';

/** The one way to name who did something. The handle leads to the page of that person. */
export function Person({
  id,
  projectId,
  name: given,
  newTab,
}: {
  /** The recorded identity, such as `user:…` or the key of an agent. */
  id?: string;
  projectId?: string;
  /** The words to show, when the view already has them. */
  name?: string;
  newTab?: boolean;
}) {
  const person = usePerson(id, projectId);
  const name = given ?? person.name ?? (id && composeActorLabel(id)) ?? 'Author not recorded';
  const { handle, href } = person;
  const at = handle && href ? name.lastIndexOf(handle) : -1;
  if (!handle || !href || at < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, at)}
      <Link
        className={styles.link}
        prefetch={false}
        href={href}
        {...(newTab && { target: '_blank', rel: 'noopener' })}
      >
        {handle}
      </Link>
      {name.slice(at + handle.length)}
    </>
  );
}
