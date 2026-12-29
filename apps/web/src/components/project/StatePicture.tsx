'use client';

import { ImageIcon } from 'lucide-react';
import { useContext, useState } from 'react';
import { statePicture } from '@/domain/statePicture';
import { ProjectDetailContext } from '@/hooks/projects/useProjectDetail';
import styles from './StatePicture.module.css';

/**
 * A picture always looks the same, wherever a value shows it. Only people who can open the project
 * get the picture itself. Everyone else reads its name.
 */
export function StatePicture({ value }: { value: unknown }) {
  const projectId = useContext(ProjectDetailContext)?.projectId;
  const [missing, setMissing] = useState<string>();
  const picture = statePicture(value);
  if (!picture) return null;
  const src = `/api/v1/projects/${encodeURIComponent(projectId ?? '')}/pictures/${picture.sha256}`;
  return (
    <span className={styles.picture}>
      {projectId && missing !== src && (
        <a href={src} target="_blank" rel="noreferrer" title="Open the full picture">
          <img
            src={src}
            alt={picture.name}
            loading="lazy"
            decoding="async"
            onError={() => setMissing(src)}
          />
        </a>
      )}
      <span className={styles.name}>
        <ImageIcon aria-hidden="true" />
        {picture.name}
        {missing === src && ' (picture not available)'}
      </span>
    </span>
  );
}
