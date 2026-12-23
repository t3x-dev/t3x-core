'use client';

import { ArrowLeft, FilePlus2, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  normalizedTagDraft,
  PublicCatalogTagsInput,
} from '@/components/explore/PublicCatalogTagsInput';
import { Badge } from '@/components/ui/badge';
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
import {
  publishedSchemaFamilyId,
  publishedSchemaReleaseId,
} from '@/domain/schemas/publishedSchemaVersions';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import type {
  PublishedSchemaVersionManifest,
  SchemaCompositionWorkspaceContext,
  YSchemaArtifactFamily,
} from '@/types/schemaModules';
import type { SchemaFamilyPreview, SchemaReleasePreview } from '@/types/schemas';
import { cn } from '@/utils/cn';
import { SchemaModuleRegistry } from './modules/SchemaModuleRegistry';
import { SchemaBindingActions, type SchemaBindingActionsState } from './SchemaBindingActions';
import { SchemaReleaseDetail } from './SchemaReleaseDetail';
import { SchemaReleaseList } from './SchemaReleaseList';

interface SchemaIdentityUpdate {
  displayName: string;
  description: string;
  tags: string[];
}

interface SchemaRegistryProps {
  bindingActions?: SchemaBindingActionsState;
  compositionWorkspace?: SchemaCompositionWorkspaceContext;
  defaultFamilyId: string;
  families: SchemaFamilyPreview[];
  canManageIdentity?: (family: SchemaFamilyPreview) => boolean;
  onArchiveIdentity?: (family: SchemaFamilyPreview) => Promise<void>;
  onRestoreIdentity?: (family: SchemaFamilyPreview) => Promise<void>;
  onUpdateIdentity?: (family: SchemaFamilyPreview, update: SchemaIdentityUpdate) => Promise<void>;
}

type LibraryScope = 'all' | 'mine' | 'official';

export function SchemaRegistry({
  bindingActions,
  compositionWorkspace,
  defaultFamilyId,
  families,
  canManageIdentity,
  onArchiveIdentity,
  onRestoreIdentity,
  onUpdateIdentity,
}: SchemaRegistryProps) {
  const preferenceScope = compositionWorkspace
    ? { projectId: compositionWorkspace.projectId }
    : 'user';
  const {
    value: registryView,
    select: chooseRegistryView,
    show: setRegistryView,
  } = useViewPreference({
    key: 't3x.schema.registry',
    scope: preferenceScope,
    options: ['compose', 'versions'],
    defaultValue: 'versions',
  });
  const initialFamily =
    families.find((family) => family.id === defaultFamilyId) ?? families[0] ?? null;
  const [selectedFamilyId, setSelectedFamilyId] = useState(initialFamily?.id ?? '');
  const [selectedReleaseIds, setSelectedReleaseIds] = useState<Record<string, string>>({});
  const {
    value: activeView,
    select: setActiveView,
    show: showView,
  } = useViewPreference({
    key: 't3x.schema.release-view',
    scope: preferenceScope,
    options: ['structure', 'relations', 'rules', 'changes'],
    defaultValue: 'structure',
  });
  const [linkedArtifact, setLinkedArtifact] = useState<{
    canonicalName: string;
    version?: string;
  }>();
  const [query, setQuery] = useState('');
  const {
    value: scope,
    select: setScope,
    show: showScope,
  } = useViewPreference({
    key: 't3x.schema.library-scope',
    scope: preferenceScope,
    options: ['all', 'mine', 'official'],
    defaultValue: 'all',
  });
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTags, setEditTags] = useState({ tags: [] as string[], input: '' });
  const [identityPending, setIdentityPending] = useState(false);
  const [identityFeedback, setIdentityFeedback] = useState<string>();

  useEffect(() => {
    const routeQuery = new URLSearchParams(window.location.search);
    const catalogName = routeQuery.get('catalogName');
    const catalogVersion = routeQuery.get('catalogVersion');
    if (catalogName && catalogVersion) {
      const family = families.find((item) => item.canonicalName === catalogName);
      const release = family?.releases.find((item) => item.version === catalogVersion);
      if (family && release) {
        setSelectedFamilyId(family.id);
        setSelectedReleaseIds((previous) => ({ ...previous, [family.id]: release.id }));
        showScope('all');
        setRegistryView('versions');
      }
      return;
    }
    if (routeQuery.get('mode') !== 'compose') return;
    const linkedFamily = routeQuery.get('family');
    if (linkedFamily && families.some((family) => family.id === linkedFamily)) {
      showScope('all');
      setSelectedFamilyId(linkedFamily);
    }
    const canonicalName = routeQuery.get('module');
    if (canonicalName) {
      setLinkedArtifact({
        canonicalName,
        version: routeQuery.get('version') ?? undefined,
      });
    }
    setRegistryView('compose');
  }, [families, showScope, setRegistryView]);

  const visibleFamilies = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return families.filter((family) => {
      const source = schemaSourceTag(family.tags);
      const searchable = [family.name, family.canonicalName, ...(family.tags ?? [])]
        .join(' ')
        .toLowerCase();
      return (
        (!normalizedQuery || searchable.includes(normalizedQuery)) &&
        (scope === 'all' ||
          (scope === 'mine' && source === 'team') ||
          (scope === 'official' && source === 'official'))
      );
    });
  }, [families, query, scope]);

  useEffect(() => {
    if (visibleFamilies.some((family) => family.id === selectedFamilyId)) return;
    setSelectedFamilyId(
      visibleFamilies.find((family) => family.id === defaultFamilyId)?.id ??
        visibleFamilies[0]?.id ??
        ''
    );
    setIdentityFeedback(undefined);
  }, [defaultFamilyId, selectedFamilyId, visibleFamilies]);

  const selectedFamily = families.find((family) => family.id === selectedFamilyId) ?? null;
  const selectedRelease = selectedFamily
    ? (selectedFamily.releases.find(
        (release) => release.id === selectedReleaseIds[selectedFamily.id]
      ) ?? null)
    : null;
  const comparisonBaseRelease = selectedRelease
    ? (selectedFamily?.releases.find(
        (release) => release.id === selectedRelease.changesBaseReleaseId
      ) ?? null)
    : null;
  const canManageSelectedIdentity =
    isUserManagedSchema(selectedFamily) &&
    (!selectedFamily || !canManageIdentity || canManageIdentity(selectedFamily));

  function handleSelectFamily(familyId: string) {
    setSelectedFamilyId(familyId);
    setIdentityFeedback(undefined);
  }

  function handleSelectRelease(releaseId: string) {
    if (!selectedFamily) return;
    setSelectedReleaseIds((releaseIds) => ({
      ...releaseIds,
      [selectedFamily.id]: releaseId,
    }));
  }

  async function handleVersionPublished(version: PublishedSchemaVersionManifest) {
    await compositionWorkspace?.onPublished?.(version);
    const publishedFamily = publishedSchemaFamilyId(version.canonicalName);
    setSelectedFamilyId(publishedFamily);
    setSelectedReleaseIds((releaseIds) => ({
      ...releaseIds,
      [publishedFamily]: publishedSchemaReleaseId(version.canonicalName, version.version),
    }));
    showScope('all');
    showView('structure');
    setRegistryView('versions');
  }

  function openIdentityEditor() {
    if (!selectedFamily) return;
    setEditName(selectedFamily.name);
    setEditDescription(selectedFamily.description);
    setEditTags({ tags: userEditableSchemaTags(selectedFamily.tags), input: '' });
    setEditOpen(true);
  }

  async function saveIdentity() {
    if (!selectedFamily || !onUpdateIdentity) return;
    setIdentityPending(true);
    setIdentityFeedback(undefined);
    try {
      await onUpdateIdentity(selectedFamily, {
        displayName: editName.trim(),
        description: editDescription.trim(),
        tags: normalizedTagDraft(editTags),
      });
      setEditOpen(false);
      setIdentityFeedback('Schema metadata updated. Published versions were not changed.');
    } catch (error) {
      setIdentityFeedback(
        error instanceof Error ? error.message : 'Schema metadata could not be updated.'
      );
    } finally {
      setIdentityPending(false);
    }
  }

  async function toggleArchive() {
    if (!selectedFamily) return;
    const archived = selectedFamily.lifecycleStatus === 'archived';
    const action = archived ? onRestoreIdentity : onArchiveIdentity;
    if (!action) return;
    setIdentityPending(true);
    setIdentityFeedback(undefined);
    try {
      await action(selectedFamily);
      setIdentityFeedback(
        archived
          ? 'Schema restored to the active library.'
          : 'Schema archived. Public releases are unavailable until restored.'
      );
    } catch (error) {
      setIdentityFeedback(error instanceof Error ? error.message : 'Schema status update failed.');
    } finally {
      setIdentityPending(false);
    }
  }

  if (registryView === 'compose') {
    return (
      <section className="h-full overflow-auto bg-[var(--surface-app)] p-2.5 min-[481px]:p-4">
        <div className="mx-auto w-full max-w-[1480px]">
          <SchemaRegistryHeader registryView={registryView} onViewChange={chooseRegistryView} />
          <SchemaModuleRegistry
            family={schemaArtifactFamily(selectedFamily?.id)}
            initialArtifactName={linkedArtifact?.canonicalName}
            initialArtifactVersion={linkedArtifact?.version}
            nextVersion={suggestNextVersion(selectedFamily?.releases ?? [])}
            workspace={
              compositionWorkspace
                ? { ...compositionWorkspace, onPublished: handleVersionPublished }
                : undefined
            }
          />
        </div>
      </section>
    );
  }

  return (
    <section
      data-module-library="true"
      className="h-full overflow-auto bg-[var(--surface-app)] p-2.5 min-[481px]:p-4"
    >
      <div className="mx-auto w-full max-w-[1480px]">
        <SchemaRegistryHeader registryView={registryView} onViewChange={chooseRegistryView} />

        <section
          data-module-library-layout="true"
          className="mt-3 overflow-hidden rounded-[var(--radius-lg)] border border-[var(--stroke-divider)] bg-[var(--surface-panel)] shadow-sm min-[961px]:grid min-[961px]:min-h-[760px] min-[961px]:grid-cols-[300px_minmax(0,1fr)]"
        >
          <SchemaLibrary
            activeFamilyId={selectedFamily?.id ?? ''}
            families={visibleFamilies}
            onQueryChange={setQuery}
            onScopeChange={setScope}
            onSelect={handleSelectFamily}
            query={query}
            scope={scope}
          />

          {selectedFamily ? (
            <div data-module-detail="true" className="min-w-0">
              <SchemaIdentityHeader
                identityPending={identityPending}
                onEdit={canManageSelectedIdentity ? openIdentityEditor : undefined}
                onToggleArchive={canManageSelectedIdentity ? toggleArchive : undefined}
                selectedFamily={selectedFamily}
              />
              {identityFeedback ? (
                <output className="block border-t border-[var(--stroke-divider)] px-4 py-2 text-xs text-[var(--text-secondary)]">
                  {identityFeedback}
                </output>
              ) : null}
              <section
                data-module-versions="true"
                className="grid min-h-[600px] border-t border-[var(--stroke-divider)] min-[1101px]:grid-cols-[250px_minmax(0,1fr)]"
              >
                <SchemaReleaseList
                  onSelectRelease={handleSelectRelease}
                  releases={selectedFamily.releases}
                  selectedReleaseId={selectedRelease?.id}
                />
                {selectedRelease ? (
                  <SchemaReleaseDetail
                    activeView={activeView}
                    actions={
                      bindingActions ? (
                        <SchemaBindingActions
                          actions={bindingActions}
                          selectedRelease={selectedRelease}
                        />
                      ) : undefined
                    }
                    comparisonBaseRelease={comparisonBaseRelease}
                    onViewChange={setActiveView}
                    release={selectedRelease}
                  />
                ) : (
                  <div
                    data-module-empty="true"
                    className="grid min-h-[420px] place-items-center p-8 text-center"
                  >
                    <div className="max-w-sm">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        Select a Schema version
                      </h3>
                      <p className="mt-1 text-xs leading-5 text-[var(--text-secondary)]">
                        Versions are not project defaults. Select an exact version to inspect it or
                        apply it to a Workspace.
                      </p>
                    </div>
                  </div>
                )}
              </section>
            </div>
          ) : (
            <div className="grid min-h-[520px] place-items-center p-8 text-center text-sm text-[var(--text-secondary)]">
              No Schema matches the current library selection.
            </div>
          )}
        </section>
      </div>

      <Dialog onOpenChange={setEditOpen} open={editOpen}>
        <DialogContent className="sm:max-w-[520px]">
          <DialogHeader>
            <DialogTitle>Edit Schema metadata</DialogTitle>
            <DialogDescription>
              Update discoverability metadata. Immutable published versions are not modified.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <label className="grid gap-1.5 text-xs font-medium" htmlFor="schema-display-name">
              Display name
              <Input
                id="schema-display-name"
                onChange={(event) => setEditName(event.target.value)}
                value={editName}
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium" htmlFor="schema-description">
              Description
              <Textarea
                id="schema-description"
                onChange={(event) => setEditDescription(event.target.value)}
                rows={3}
                value={editDescription}
              />
            </label>
            <PublicCatalogTagsInput
              type="schemas"
              value={editTags}
              onChange={setEditTags}
              maxCount={40}
              maxLength={80}
              disabled={identityPending}
            />
          </div>
          <DialogFooter>
            <Button onClick={() => setEditOpen(false)} type="button" variant="canvas-outline">
              Cancel
            </Button>
            <Button
              disabled={
                identityPending || !editName.trim() || normalizedTagDraft(editTags).length > 40
              }
              onClick={() => void saveIdentity()}
              type="button"
              variant="commit"
            >
              {identityPending ? 'Saving…' : 'Save metadata'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

function schemaSourceTag(tags: string[] | undefined): 'official' | 'team' | 'community' {
  const value = tags
    ?.find((tag) => tag.toLowerCase().startsWith('source:'))
    ?.toLowerCase()
    .slice(7);
  if (value === 'team' || value === 'community') return value;
  return 'official';
}

function userEditableSchemaTags(tags: string[] | undefined): string[] {
  return (tags ?? []).filter((tag) => !tag.toLowerCase().startsWith('source:'));
}

function isUserManagedSchema(family: SchemaFamilyPreview | null): boolean {
  return Boolean(
    family?.artifactId &&
      family.metadataRevision &&
      (family.source === 'team' || family.source === 'community')
  );
}

function SchemaRegistryHeader({
  onViewChange,
  registryView,
}: {
  onViewChange: (view: 'compose' | 'versions') => void;
  registryView: 'compose' | 'versions';
}) {
  return (
    <header className="flex flex-col items-start justify-between gap-4 min-[721px]:flex-row min-[721px]:items-center">
      <div>
        <p className="mb-[3px] text-[11px] font-bold uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
          Repository contracts
        </p>
        <h2
          className="text-xl font-bold leading-[1.3] text-[var(--text-primary)]"
          id="schemas-page-title"
        >
          Schemas
        </h2>
        <p className="mt-0.5 max-w-[820px] text-[13px] leading-5 text-[var(--text-secondary)]">
          {registryView === 'versions'
            ? 'Manage Schema identities and inspect immutable versions. Compose Modules to publish without changing existing history.'
            : 'Assemble Modules with automatic saving, verify the result, then publish an immutable Schema version.'}
        </p>
      </div>
      <Button
        className="h-[36px] rounded-[var(--radius-md)] px-3 text-[13px]"
        onClick={() => onViewChange(registryView === 'versions' ? 'compose' : 'versions')}
        type="button"
        variant={registryView === 'versions' ? 'commit' : 'canvas-outline'}
      >
        {registryView === 'versions' ? <FilePlus2 /> : <ArrowLeft />}
        <span>
          {registryView === 'versions' ? 'Compose with modules' : 'Back to Schema library'}
        </span>
      </Button>
    </header>
  );
}

function SchemaLibrary({
  activeFamilyId,
  families,
  onQueryChange,
  onScopeChange,
  onSelect,
  query,
  scope,
}: {
  activeFamilyId: string;
  families: SchemaFamilyPreview[];
  onQueryChange: (value: string) => void;
  onScopeChange: (value: LibraryScope) => void;
  onSelect: (familyId: string) => void;
  query: string;
  scope: LibraryScope;
}) {
  return (
    <aside
      className="min-w-0 border-b border-[var(--stroke-divider)] bg-[var(--surface-card)] min-[961px]:border-r min-[961px]:border-b-0"
      aria-label="Schema library"
    >
      <header className="border-b border-[var(--stroke-divider)] p-3">
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">Schema library</h3>
          <span className="text-[11px] text-[var(--text-tertiary)]">{families.length} schemas</span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-[var(--text-tertiary)]" />
          <Input
            aria-label="Search Schemas"
            className="h-9 pl-8 text-xs"
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder="Search name, canonical, or tag"
            type="search"
            value={query}
          />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1 rounded-[var(--radius-md)] bg-[var(--surface-panel)] p-1">
          {(['all', 'mine', 'official'] as const).map((value) => (
            <button
              className={cn(
                'inline-flex h-7 items-center justify-center rounded-[var(--radius-sm)] text-[10px] font-semibold leading-none text-[var(--text-secondary)]',
                scope === value && 'bg-[var(--surface-card)] text-[var(--text-primary)] shadow-sm'
              )}
              key={value}
              onClick={() => onScopeChange(value)}
              type="button"
            >
              {value === 'all' ? 'All' : value === 'mine' ? 'My Schemas' : 'Official'}
            </button>
          ))}
        </div>
      </header>
      <section
        aria-label="Schema results"
        className="grid max-h-[420px] content-start gap-1 overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 [scrollbar-gutter:stable] min-[961px]:max-h-[610px]"
      >
        {families.map((family) => {
          return (
            <button
              className={cn(
                'rounded-[var(--radius-md)] border border-transparent p-2.5 text-left hover:border-[var(--stroke-divider)] hover:bg-[var(--hover-bg)]',
                family.id === activeFamilyId &&
                  'border-[var(--accent-commit)]/30 bg-[var(--accent-commit-soft)] shadow-[inset_3px_0_0_var(--accent-commit)]'
              )}
              aria-pressed={family.id === activeFamilyId}
              key={family.id}
              onClick={() => onSelect(family.id)}
              type="button"
            >
              <span className="flex items-start justify-between gap-2">
                <strong className="truncate text-xs">{family.name}</strong>
                <Badge className="font-mono text-[9px]" variant="outline">
                  {family.releases.length}v
                </Badge>
              </span>
              <span className="mt-1 block truncate font-mono text-[9px] text-[var(--text-tertiary)]">
                {family.canonicalName}
              </span>
              <span className="mt-2 flex flex-wrap gap-1">
                <Badge
                  className="text-[9px]"
                  variant={family.source === 'team' ? 'pending' : 'outline'}
                >
                  {family.source === 'team' ? 'Composed' : 'Official'}
                </Badge>
                {userEditableSchemaTags(family.tags)
                  .slice(0, 2)
                  .map((tag) => (
                    <Badge className="text-[9px]" key={tag} variant="secondary">
                      {tag.replace(/^[^:]+:/, '')}
                    </Badge>
                  ))}
              </span>
            </button>
          );
        })}
        {families.length === 0 ? (
          <p className="px-3 py-10 text-center text-xs text-[var(--text-secondary)]">
            No Schemas match this search or status.
          </p>
        ) : null}
      </section>
    </aside>
  );
}

function SchemaIdentityHeader({
  identityPending,
  onEdit,
  onToggleArchive,
  selectedFamily,
}: {
  identityPending?: boolean;
  onEdit?: () => void;
  onToggleArchive?: () => Promise<void>;
  selectedFamily: SchemaFamilyPreview;
}) {
  const archived = selectedFamily.lifecycleStatus === 'archived';
  const publishedCount = selectedFamily.releases.filter(
    (release) => release.status !== 'draft'
  ).length;
  const workspaceCount = selectedFamily.releases.reduce(
    (total, release) => total + release.usedByWorkspaceCount,
    0
  );
  const commitCount = selectedFamily.releases.reduce(
    (total, release) => total + release.usedByCommitCount,
    0
  );
  return (
    <header>
      <div className="flex flex-wrap items-start justify-between gap-4 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold">{selectedFamily.name}</h3>
            <Badge variant={archived ? 'outline' : 'success'}>
              {archived ? 'Archived' : 'Active'}
            </Badge>
            <Badge variant="pending">
              {selectedFamily.source === 'team' ? 'Composed' : 'Official'}
            </Badge>
          </div>
          <p className="mt-1 truncate font-mono text-[10px] text-[var(--text-tertiary)]">
            {selectedFamily.canonicalName}
          </p>
          <p className="mt-2 max-w-[820px] text-xs leading-5 text-[var(--text-secondary)]">
            {selectedFamily.description}
          </p>
          <div className="mt-2 flex flex-wrap gap-1">
            {userEditableSchemaTags(selectedFamily.tags).map((tag) => (
              <Badge className="text-[9px]" key={tag} variant="secondary">
                {tag.replace(/^[^:]+:/, '')}
              </Badge>
            ))}
          </div>
        </div>
        {onEdit || onToggleArchive ? (
          <div className="flex flex-wrap gap-2">
            {onEdit ? (
              <Button
                disabled={identityPending}
                onClick={onEdit}
                size="sm"
                type="button"
                variant="canvas-outline"
              >
                Edit metadata
              </Button>
            ) : null}
            {onToggleArchive ? (
              <Button
                disabled={identityPending}
                onClick={() => void onToggleArchive()}
                size="sm"
                type="button"
                variant="canvas-outline"
              >
                {archived ? 'Restore Schema' : 'Archive Schema'}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
      <dl className="grid gap-px border-t border-[var(--stroke-divider)] bg-[var(--stroke-divider)] min-[481px]:grid-cols-2 min-[721px]:grid-cols-4">
        <SchemaFact label="Versions" value={String(selectedFamily.releases.length)} mono />
        <SchemaFact label="Published" value={String(publishedCount)} mono />
        <SchemaFact label="Usage" value={`${commitCount} commits · ${workspaceCount} workspaces`} />
        <SchemaFact
          label="Updated"
          value={selectedFamily.updatedAt ?? selectedFamily.releases[0]?.updatedLabel ?? '—'}
        />
      </dl>
    </header>
  );
}

function SchemaFact({ label, mono, value }: { label: string; mono?: boolean; value: string }) {
  return (
    <div className="min-w-0 bg-[var(--surface-panel)] px-4 py-3">
      <dt className="mb-1 text-[9px] font-bold uppercase tracking-[0.06em] text-[var(--text-tertiary)]">
        {label}
      </dt>
      <dd className={cn('m-0 truncate text-xs font-semibold', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

function schemaArtifactFamily(value?: string): YSchemaArtifactFamily {
  return value === 'skill' || value === 'prompt' || value === 'esphome-device' ? value : 'prd';
}

function suggestNextVersion(releases: SchemaReleasePreview[]): string {
  const semanticVersions = releases
    .map((release) => /^(\d+)\.(\d+)\.(\d+)$/.exec(release.version))
    .filter((match): match is RegExpExecArray => match !== null)
    .map((match) => [Number(match[1]), Number(match[2]), Number(match[3])] as const)
    .sort((left, right) => right[0] - left[0] || right[1] - left[1] || right[2] - left[2]);
  const latest = semanticVersions[0];
  return latest ? `${latest[0]}.${latest[1]}.${latest[2] + 1}` : '1.0.0';
}
