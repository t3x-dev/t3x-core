'use client';

import type { RepositoryIconSelection } from '@t3x-dev/api-client';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { isReadyMade, READY_MADE_LOGOS, ReadyMadeLogo } from '@/components/art/ReadyMadeLogo';
import { Button } from '@/components/ui/button';
import { LOGO_COLORS } from '@/domain/logoColors';
import styles from './PicturePicker.module.css';
import { SettingsDialog } from './SettingsList';

type Color = RepositoryIconSelection['color'];
/** A new picture: a file, a ready-made logo with the drawing on screen, or null for the letters. */
export type PictureChoice =
  | { file: File }
  | { selection: RepositoryIconSelection; drawing: SVGSVGElement }
  | null;

const LOGOS = Object.keys(READY_MADE_LOGOS).filter(isReadyMade);
const COLORS = (Object.keys(LOGO_COLORS) as Color[]).filter((color) => color !== 'amber');

/** One picker for every picture: upload your own, choose a ready-made logo, or keep the letters. */
export function PicturePicker({
  title,
  letters,
  round = false,
  current,
  selected,
  onSave,
  onClose,
}: {
  title: string;
  /** What shows without a picture, and what its button says. */
  letters: { shown: string; action: string };
  round?: boolean;
  /** The picture as it is now. Null means that the letters show. */
  current: ReactNode;
  selected?: RepositoryIconSelection | null;
  onSave: (choice: PictureChoice) => Promise<void>;
  onClose: () => void;
}) {
  const [choice, setChoice] = useState<
    { file: File; url: string } | { logo: (typeof LOGOS)[number] } | null | undefined
  >();
  const [color, setColor] = useState<Color>(selected?.color ?? 'slate');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLSpanElement>(null);

  const url = choice && 'file' in choice ? choice.url : undefined;
  useEffect(() => () => (url ? URL.revokeObjectURL(url) : undefined), [url]);

  const saved = selected && isReadyMade(selected.key) ? selected.key : undefined;
  const logo = choice === undefined ? saved : choice && 'logo' in choice ? choice.logo : undefined;
  const changed = choice !== undefined && !(logo && logo === saved && color === selected?.color);

  async function save() {
    if (busy || !changed) return;
    setBusy(true);
    setError('');
    try {
      const drawing = preview.current?.querySelector('svg');
      if (choice && 'file' in choice) await onSave({ file: choice.file });
      else if (logo && drawing) await onSave({ selection: { key: logo, color }, drawing });
      else await onSave(null);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the picture.');
      setBusy(false);
    }
  }

  return (
    <SettingsDialog
      title={title}
      submit={busy ? 'Saving…' : 'Save'}
      busy={busy}
      disabled={!changed}
      error={error}
      onSubmit={() => void save()}
      onClose={onClose}
    >
      <div className={styles.picker} data-round={round || undefined}>
        <div className={styles.now}>
          <span ref={preview} className={styles.preview} aria-hidden="true">
            {url ? (
              // biome-ignore lint/performance/noImgElement: a file that is still on this device
              <img src={url} alt="" />
            ) : logo ? (
              <ReadyMadeLogo logo={logo} color={color} />
            ) : (
              (choice === undefined && current) || (
                <span className={styles.letters}>{letters.shown}</span>
              )
            )}
          </span>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            aria-label="Choose a picture"
            onChange={(event) => {
              const next = event.target.files?.[0];
              event.target.value = '';
              if (!next) return;
              setError('');
              setChoice({ file: next, url: URL.createObjectURL(next) });
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => file.current?.click()}
          >
            Upload
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || choice === null || (choice === undefined && !current)}
            onClick={() => setChoice(current ? null : undefined)}
          >
            {letters.action}
          </Button>
        </div>
        <fieldset disabled={busy}>
          <legend>Ready-made logos</legend>
          <div className={styles.logos}>
            {LOGOS.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={READY_MADE_LOGOS[key].name}
                aria-pressed={logo === key}
                onClick={() => setChoice({ logo: key })}
              >
                <ReadyMadeLogo logo={key} color={color} />
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Color</legend>
          <div className={styles.colors}>
            {COLORS.map((key) => (
              <button
                key={key}
                type="button"
                aria-label={LOGO_COLORS[key].name}
                aria-pressed={color === key}
                style={{ '--ground': LOGO_COLORS[key].ground } as CSSProperties}
                onClick={() => {
                  setColor(key);
                  if (logo) setChoice({ logo });
                }}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </SettingsDialog>
  );
}
