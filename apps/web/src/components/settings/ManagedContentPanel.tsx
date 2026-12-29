'use client';
import type { ManagedContentSummary } from '@t3x-dev/api-client';
import { FileText } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  normalizedTagDraft,
  PublicCatalogTagsInput,
} from '@/components/explore/PublicCatalogTagsInput';
import { AlertDialog } from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { formatUserFacingError } from '@/domain/format/errors';
import { formatDate } from '@/domain/format/formatters';
import { exploreContentPath } from '@/domain/project/exploreLocation';
import { useManagedContent } from '@/hooks/settings/useManagedContent';
import { useSettingsNamespace } from '@/hooks/settings/useSettingsNamespace';
import { NamespaceSettingsRecovery } from './NamespaceSettingsRecovery';
import {
  IconTile,
  RowMenu,
  SettingsGroup,
  SettingsList,
  SettingsNote,
  SettingsRow,
} from './SettingsList';

/** Snapshots that this workspace made public. */
export function ManagedContentPanel() {
  const context = useSettingsNamespace();
  const { account } = context;
  return (
    <SettingsGroup title="Published" main>
      {!account ? (
        <NamespaceSettingsRecovery context={context} />
      ) : !account.authorized_actions.includes('content:manage') ? (
        <SettingsNote>Only an owner or an admin can manage what is published.</SettingsNote>
      ) : (
        <SnapshotList
          key={account.current_membership.membership_id}
          namespaceId={account.namespace.namespace_id}
          refreshAuthority={context.refetch}
        />
      )}
    </SettingsGroup>
  );
}

function SnapshotList({
  namespaceId,
  refreshAuthority,
}: {
  namespaceId: string;
  refreshAuthority: () => void;
}) {
  const [cursors, setCursors] = useState<string[]>([]);
  const [selected, setSelected] = useState<ManagedContentSummary>();
  const [editing, setEditing] = useState<ManagedContentSummary>();
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editTags, setEditTags] = useState({ tags: [] as string[], input: '' });
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState('');
  const page = useManagedContent(namespaceId, cursors.at(-1) ?? null, refreshAuthority);

  function openEditor(item: ManagedContentSummary) {
    setEditTitle(item.title);
    setEditSummary(item.summary);
    setEditTags({ tags: item.tags, input: '' });
    setEditing(item);
  }

  async function saveMetadata() {
    if (!editing || busy || !editTitle.trim()) return;
    const item = editing;
    setBusy(item.snapshotId);
    setMessage('');
    try {
      await page.updateMetadata(item.snapshotId, {
        title: editTitle.trim(),
        summary: editSummary.trim(),
        tags: normalizedTagDraft(editTags),
      });
      setEditing(undefined);
      setMessage(`Updated “${editTitle.trim()}”.`);
    } catch (error) {
      toast.error(`Could not update “${item.title}”.`, {
        description: formatUserFacingError(error, 'Try again.'),
      });
    } finally {
      setBusy(undefined);
    }
  }

  async function confirm() {
    if (!selected || busy) return;
    setSelected(undefined);
    setBusy(selected.snapshotId);
    setMessage('');
    try {
      await page.withdraw(selected.snapshotId);
      setMessage(`Withdrew “${selected.title}”.`);
    } catch (error) {
      toast.error(`Could not withdraw “${selected.title}”.`, {
        description: formatUserFacingError(error, 'Try again.'),
      });
    } finally {
      setBusy(undefined);
    }
  }
  return (
    <>
      {message && <output>{message}</output>}
      {page.error ? (
        <SettingsNote error retry={page.refetch}>
          {formatUserFacingError(page.error, 'Could not load what is published.')}
        </SettingsNote>
      ) : page.isLoading ? (
        <SettingsNote>Loading</SettingsNote>
      ) : (
        page.data && (
          <>
            {page.data.items.length === 0 ? (
              <SettingsNote>
                {cursors.length ? 'Nothing more.' : 'Nothing published yet.'}
              </SettingsNote>
            ) : (
              <SettingsList label="Published">
                {page.data.items.map((item) => {
                  const open = item.status === 'published';
                  return (
                    <SettingsRow
                      key={item.snapshotId}
                      icon={
                        <IconTile>
                          <FileText />
                        </IconTile>
                      }
                      name={
                        open ? (
                          <Link href={exploreContentPath(item.snapshotId)}>{item.title}</Link>
                        ) : (
                          item.title
                        )
                      }
                      detail={formatDate(item.publishedAt)}
                      status={open ? 'Public' : 'Withdrawn'}
                      tone={open ? 'good' : undefined}
                      action={
                        open && (
                          <RowMenu
                            label={`Manage ${item.title}`}
                            disabled={!!busy}
                            items={[
                              { label: 'Edit details', onSelect: () => openEditor(item) },
                              {
                                label: 'Withdraw',
                                danger: true,
                                onSelect: () => setSelected(item),
                              },
                            ]}
                          />
                        )
                      }
                    />
                  );
                })}
              </SettingsList>
            )}
            {(cursors.length > 0 || page.data.next_cursor) && (
              <nav aria-label="Snapshot pages" className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!busy || !cursors.length}
                  onClick={() => setCursors(cursors.slice(0, -1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!!busy || !page.data.next_cursor}
                  onClick={() => {
                    if (page.data?.next_cursor) setCursors([...cursors, page.data.next_cursor]);
                  }}
                >
                  Next
                </Button>
              </nav>
            )}
          </>
        )
      )}
      {selected && (
        <AlertDialog
          open
          title={`Withdraw “${selected.title}”?`}
          description="The public link and directory entries will become unavailable. Readers may keep copies they already downloaded."
          confirmLabel="Withdraw snapshot"
          variant="destructive"
          onConfirm={() => void confirm()}
          onOpenChange={(open) => {
            if (!open) setSelected(undefined);
          }}
        />
      )}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(open) => {
          if (!open && !busy) setEditing(undefined);
        }}
      >
        <DialogContent className="max-h-[85dvh] min-w-0 overflow-x-hidden overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit published details</DialogTitle>
            <DialogDescription>The content and its link stay the same.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <label className="grid gap-1 text-sm" htmlFor="content-metadata-title">
              Title
              <Input
                id="content-metadata-title"
                value={editTitle}
                maxLength={160}
                onChange={(event) => setEditTitle(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-sm" htmlFor="content-metadata-summary">
              Summary
              <Textarea
                id="content-metadata-summary"
                value={editSummary}
                maxLength={2000}
                onChange={(event) => setEditSummary(event.target.value)}
              />
            </label>
            <PublicCatalogTagsInput
              type="content"
              value={editTags}
              onChange={setEditTags}
              maxCount={24}
              maxLength={64}
              disabled={Boolean(busy)}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditing(undefined)}
              disabled={Boolean(busy)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void saveMetadata()}
              disabled={
                Boolean(busy) || !editTitle.trim() || normalizedTagDraft(editTags).length > 24
              }
            >
              {busy ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
