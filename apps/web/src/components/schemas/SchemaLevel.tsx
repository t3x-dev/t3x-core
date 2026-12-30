import type { SchemaMode } from '@t3x-dev/yschema';
import type { ReactNode } from 'react';
import { schemaModeEffects, schemaModeLabels } from '@/domain/schemas/schemaRestrictions';
import s from './SchemaLevel.module.css';

const frames: Record<SchemaMode, string> = {
  strict: 'M1 1h14v14H1z',
  guided: 'M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4',
  free: 'M1 1h.01M8 1h.01M15 1h.01M1 8h.01M15 8h.01M1 15h.01M8 15h.01M15 15h.01',
};

/** A value and the fence around it: closed, open at the sides, or only marked out. */
export function LevelMark({ level, size = 16 }: { level: SchemaMode; size?: number }) {
  return (
    <svg
      className={s.mark}
      data-level={level}
      role="img"
      aria-label={schemaModeLabels[level].name}
      width={size}
      height={size}
      viewBox="0 0 16 16"
    >
      <title>{schemaModeLabels[level].name}</title>
      <path className={s.fence} d={frames[level]} />
      <path className={s.core} d="M5 5h6v6H5z" />
    </svg>
  );
}

/** The place a schema keeps for a value. An outline is a rule, a filled chip is a value. */
export function Slot({
  level,
  required,
  fits,
  children,
}: {
  level?: SchemaMode;
  required?: boolean;
  /** Whether the value inside passes. Leave it out when nothing was checked. */
  fits?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={s.slot}
      data-level={level}
      data-line={level === 'free' ? 'dots' : required ? 'closed' : 'gaps'}
      data-fits={fits}
    >
      {children}
    </span>
  );
}

const order: SchemaMode[] = ['strict', 'guided', 'free'];

/** The three levels, with the one that holds now. They are buttons only while editing. */
export function LevelScale({
  level,
  onChange,
}: {
  level: SchemaMode;
  onChange?: (level: SchemaMode) => void;
}) {
  return (
    <ul className={s.scale} aria-label="Level">
      {order.map((item) => {
        const content = (
          <>
            <LevelMark level={item} size={20} />
            <strong>{schemaModeLabels[item].name}</strong>
            <span>{schemaModeEffects[item]}</span>
          </>
        );
        return (
          <li key={item} data-level={item} aria-current={item === level || undefined}>
            {onChange ? (
              <button type="button" aria-pressed={item === level} onClick={() => onChange(item)}>
                {content}
              </button>
            ) : (
              <div>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
