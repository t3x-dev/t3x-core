import { CheckCircle2, GitCommitHorizontal, Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import { ACCENTS, DESIGNS } from '@/components/settings/appearanceOptions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { DesignVariant } from '@/store/settingsStore';
import styles from './AppearancePalette.module.css';

export function AppearancePalette() {
  const [design, setDesign] = useState<DesignVariant>('design1');
  const [message, setMessage] = useState(
    'Hover or tab through the controls. Changes stay in this preview.'
  );

  return (
    <section aria-labelledby="palette-heading" className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="palette-heading" className="text-lg font-semibold">
          Appearance
        </h2>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(DESIGNS) as DesignVariant[]).map((id) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant={design === id ? 'default' : 'outline'}
              aria-pressed={design === id}
              onClick={() => setDesign(id)}
            >
              {DESIGNS[id]}
            </Button>
          ))}
        </div>
      </div>
      <p aria-live="polite" className="mt-2 mb-4 text-sm text-[var(--text-secondary)]">
        {message}
      </p>
      {(['light', 'dark'] as const).map((mode) => (
        <div className={styles.row} key={mode}>
          {ACCENTS.map(({ value, label }) => {
            const title = `${label} · ${mode === 'light' ? 'Light' : 'Dark'}`;
            const ModeIcon = mode === 'light' ? Sun : Moon;
            return (
              <article
                aria-label={title}
                key={value}
                className={styles.sample}
                data-theme-preview={mode}
                data-design={design}
                data-accent-color={value}
              >
                <header>
                  <h3>
                    <ModeIcon size={15} aria-hidden="true" /> {title}
                  </h3>
                  <Badge variant="success">
                    <CheckCircle2 aria-hidden="true" /> Passed
                  </Badge>
                </header>
                <div className={styles.selection}>
                  <label>
                    <input type="checkbox" defaultChecked /> Selected
                  </label>
                  <a href="#feedback-heading">Show information</a>
                </div>
                <div className={styles.buttons}>
                  <Button
                    size="sm"
                    type="button"
                    onClick={() => setMessage(`${title} · Save uses the selected accent.`)}
                  >
                    Save
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="commit"
                    onClick={() => setMessage(`${title} · Commit stays blue for every accent.`)}
                  >
                    <GitCommitHorizontal aria-hidden="true" /> Commit
                  </Button>
                  <Button size="sm" type="button" disabled>
                    Disabled
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ))}
    </section>
  );
}
