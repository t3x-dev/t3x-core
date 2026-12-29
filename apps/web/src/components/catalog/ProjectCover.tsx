import { useMemo } from 'react';
import { projectCover } from '@/domain/project/projectCover';
import styles from './CatalogCard.module.css';

/** A picture drawn from the project itself. It says nothing that the words beside it do not. */
export function ProjectCover({
  seed,
  fields,
  width = 640,
  height = 400,
}: {
  seed: string;
  fields?: number | null;
  width?: number;
  height?: number;
}) {
  const { ground, blocks } = useMemo(
    () => projectCover(seed, fields, width, height),
    [seed, fields, width, height]
  );
  return (
    <svg
      className={styles.art}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width={width} height={height} fill={ground} />
      {blocks.map((block, index) => (
        <rect
          key={`${block.x}:${block.y}`}
          x={block.x}
          y={block.y}
          width={block.width}
          height={block.height}
          rx="5"
          fill={block.color}
          style={{ animationDelay: `${index * 18}ms` }}
        />
      ))}
    </svg>
  );
}
