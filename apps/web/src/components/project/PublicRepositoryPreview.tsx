'use client';

import { Eye } from 'lucide-react';
import { useState } from 'react';
import { ErrorMessage, LoadingSpinner } from '@/components/layout/ApiStatus';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import type { PublicRepositoryView } from '@/domain/project/publicRepository';
import { usePublicReading } from '@/hooks/explore/useExploreData';
import styles from './PublicRepositoryPage.module.css';
import { PublicRepositoryViews, TABS } from './PublicRepositoryViews';

type Address = { projectId: string; owner: string; name: string };

function AnonymousPreview({ projectId, owner, name }: Address) {
  const [view, setView] = useState<PublicRepositoryView>('state');
  const { data, loading, error, retry } = usePublicReading(owner, name, 'preview/' + view);
  if (loading) return <LoadingSpinner message="Loading public view…" />;
  if (error) return <ErrorMessage error={new Error(error)} onRetry={retry} />;
  if (!data || data.project.projectId !== projectId)
    return <output className="p-4">Public view unavailable</output>;
  return (
    <>
      {data.values && (
        <nav aria-label="Public preview" className={styles.previewTabs}>
          {TABS.map((tab) => (
            <button
              type="button"
              key={tab.view}
              aria-pressed={tab.view === view}
              onClick={() => setView(tab.view)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      )}
      <PublicRepositoryViews data={data} view={view} preview />
    </>
  );
}

export function PublicRepositoryPreview(address: Address) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button className="w-fit" type="button" variant="outline" size="sm">
          <Eye aria-hidden />
          View as visitor
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(94vw,1280px)]">
        <div className="px-5 py-3 pr-12">
          <DialogTitle>Public view</DialogTitle>
          <DialogDescription>
            What visitors can read without signing in. Unsaved settings are excluded.
          </DialogDescription>
        </div>
        <div className={styles.preview}>
          <AnonymousPreview {...address} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
