'use client';

import {
  type RepositoryIcon,
  type RepositoryIconSelection,
  RepositoryIconSelectionSchema,
} from '@t3x-dev/api-client';
import { Shapes } from 'lucide-react';
import { useState } from 'react';
import { PicturePicker } from '@/components/settings/PicturePicker';
import { Button } from '@/components/ui/button';
import { firstLetter, RepositoryMark } from '../RepositoryIdentity';
import styles from '../RepositoryIdentity.module.css';
import { SettingsSection } from './SettingsSection';

export function RepositoryIconSettings({
  name,
  icon,
  canEdit,
  onSave,
  onUpload,
}: {
  name: string;
  icon?: RepositoryIcon | null;
  canEdit: boolean;
  onSave: (icon: RepositoryIconSelection | null) => Promise<void>;
  onUpload: (logo: File) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <SettingsSection
      id="appearance"
      icon={Shapes}
      title="Logo"
      description="People see it wherever this repository is listed."
    >
      <div className="flex flex-wrap items-center gap-3">
        <RepositoryMark icon={icon} name={name} />
        {canEdit && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Change logo"
            onClick={() => {
              setSaved(false);
              setOpen(true);
            }}
          >
            Change
          </Button>
        )}
        {saved && <output className="text-xs text-[var(--status-success)]">Logo saved.</output>}
      </div>
      {open && (
        <PicturePicker
          title="Repository logo"
          letters={{ shown: firstLetter(name), action: 'Use first letter' }}
          current={icon ? <RepositoryMark icon={icon} name={name} className={styles.fill} /> : null}
          selected={icon ? RepositoryIconSelectionSchema.safeParse(icon).data : null}
          onSave={async (choice) => {
            if (choice && 'file' in choice) await onUpload(choice.file);
            else await onSave(choice?.selection ?? null);
            setSaved(true);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </SettingsSection>
  );
}
