'use client';

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { CheckCircle2, Circle, GripVertical, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useDeploymentCapabilities } from '@/components/deployment/DeploymentCapabilitiesProvider';
import { ModelSelector } from '@/components/shared/ModelSelector';
import { useProjectCrud } from '@/hooks/projects/useProjectCrud';
import { useProviderCommands } from '@/hooks/providers/useProviderCommands';
import { useProvidersSettingsData } from '@/hooks/providers/useProvidersSettingsData';
import palette from '@/styles/management-palette.module.css';
import type { ProjectDetail, ProviderInfo, RoleAssignment } from '@/types/api';
import { cn } from '@/utils/cn';
import { SettingsSection } from './SettingsSection';

type RoleGroup = 'generation' | 'embedding' | 'extraction' | 'merge';

const ROLE_LABELS: Record<RoleGroup, string> = {
  generation: 'LLM Generation',
  embedding: 'Embedding',
  extraction: 'NLP Extraction',
  merge: 'Merge Resolution',
};

// ────────────────────────────────────────────────────────────
// Sortable Provider Card (simplified from global page)
// ────────────────────────────────────────────────────────────

function SortableProviderCard({
  provider,
  isDraggable,
  position,
}: {
  provider: ProviderInfo;
  isDraggable: boolean;
  position?: number;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: provider.id,
    disabled: !isDraggable,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        'flex items-center justify-between px-3 py-2',
        provider.configured ? 'bg-[var(--surface-primary)]' : 'bg-[var(--surface-secondary)]',
        isDragging && 'opacity-50 shadow-lg ring-2 ring-[var(--accent-commit)]'
      )}
    >
      <div className="flex items-center gap-2">
        {isDraggable ? (
          <button
            aria-label={`Reorder ${provider.name}`}
            type="button"
            className="cursor-grab active:cursor-grabbing text-[var(--text-tertiary)] hover:text-[var(--text-secondary)] touch-none"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        ) : (
          <div className="w-4" />
        )}
        {position && (
          <span className="w-4 text-center text-xs tabular-nums text-[var(--text-secondary)]">
            {position}
          </span>
        )}
        {provider.configured ? (
          <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />
        ) : (
          <Circle className="h-4 w-4 text-[var(--text-tertiary)] shrink-0" />
        )}
        <div>
          <div className="text-sm font-medium text-[var(--text-primary)]">{provider.name}</div>
          <div className="text-xs text-[var(--text-tertiary)]">
            {provider.configured ? (
              provider.default_model && <span>Default: {provider.default_model}</span>
            ) : (
              <span>Requires: {provider.required_env_keys.join(', ') || 'Local server'}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ────────────────────────────────────────────────────────────
// Sortable Role Group
// ────────────────────────────────────────────────────────────

function SortableRoleGroup({
  role,
  providers,
  isOverridden,
  saving,
  feedback,
  onReorder,
}: {
  role: RoleGroup;
  providers: ProviderInfo[];
  isOverridden: boolean;
  saving: boolean;
  feedback?: { error?: string };
  onReorder: (role: RoleGroup, oldIndex: number, newIndex: number) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const configured = providers.filter((p) => p.configured);
  const unconfigured = providers.filter((p) => !p.configured);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = configured.findIndex((p) => p.id === active.id);
    const newIndex = configured.findIndex((p) => p.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    onReorder(role, oldIndex, newIndex);
  };

  return (
    <section aria-labelledby={`provider-order-${role}`}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4
          className="text-sm font-semibold text-[var(--text-primary)]"
          id={`provider-order-${role}`}
        >
          {ROLE_LABELS[role]}
        </h4>
        <span className="text-xs text-[var(--text-secondary)]">
          {isOverridden ? 'Repository order' : 'Global order'}
        </span>
        {feedback &&
          (feedback.error ? (
            <p role="alert" className="text-xs text-[var(--status-error)]">
              {feedback.error}
            </p>
          ) : (
            <output className="text-xs text-[var(--status-success)]">
              {saving ? 'Saving order…' : 'Order saved.'}
            </output>
          ))}
      </div>

      <div className="divide-y divide-[var(--stroke-divider)] overflow-hidden rounded-[var(--radius-workbench-group)] border border-[var(--stroke-divider)]">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext
            items={configured.map((p) => p.id)}
            strategy={verticalListSortingStrategy}
          >
            {configured.map((provider, index) => (
              <SortableProviderCard
                key={provider.id}
                provider={provider}
                isDraggable={!saving && configured.length > 1}
                position={index + 1}
              />
            ))}
          </SortableContext>
        </DndContext>

        {unconfigured.map((provider) => (
          <SortableProviderCard key={provider.id} provider={provider} isDraggable={false} />
        ))}
      </div>
    </section>
  );
}

export function ProjectAiSettings({
  projectId,
  project,
  projectLoading,
}: {
  projectId: string;
  project: ProjectDetail | null;
  projectLoading: boolean;
}) {
  const { capabilities, administrationStatus, canAdministerProviderCredentials } =
    useDeploymentCapabilities();
  const [modelError, setModelError] = useState<string | null>(null);
  const [savedModel, setSavedModel] = useState<{
    provider: string | null;
    model: string | null;
  } | null>(null);
  const [modelSaving, setModelSaving] = useState(false);
  const [modelVersion, setModelVersion] = useState(0);
  const { setModel: updateProjectModel } = useProjectCrud();
  const projectModel =
    savedModel ??
    (project
      ? {
          provider: project.default_provider ?? null,
          model: project.default_model ?? null,
        }
      : null);

  const handleModelChange = async (provider: string | null, model: string | null) => {
    if (modelSaving) return;
    setModelSaving(true);
    setModelError(null);
    try {
      await updateProjectModel(projectId, provider, model);
      setSavedModel({ provider, model });
    } catch (error) {
      setModelError(error instanceof Error ? error.message : 'Failed to save model settings.');
      setModelVersion((version) => version + 1);
    } finally {
      setModelSaving(false);
    }
  };

  return (
    <SettingsSection
      description="The model and provider order used when AI proposes changes here. Replay and commits never depend on them."
      icon={Sparkles}
      id="ai"
      title="AI defaults"
    >
      <div className="grid gap-6">
        <div className="max-w-[560px]">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Default model</h3>
          <p className="mb-3 mt-0.5 text-xs text-[var(--text-tertiary)]">
            Changes save immediately. Choosing a provider resets the model to its default. Runs can
            select another model.
          </p>
          {modelError ? (
            <p className="mb-3 text-xs text-[var(--status-error)]" role="alert">
              {modelError}
            </p>
          ) : null}
          {projectLoading ? (
            <output className="text-xs text-[var(--text-tertiary)]">
              Loading project model settings...
            </output>
          ) : projectModel ? (
            <ModelSelector
              contentClassName={palette.scope}
              disabled={modelSaving}
              initialModel={projectModel.model}
              initialProvider={projectModel.provider}
              key={modelVersion}
              onChange={handleModelChange}
            />
          ) : null}
          {!modelError && (modelSaving || savedModel) && (
            <output className="mt-2 block text-xs text-[var(--status-success)]">
              {modelSaving ? 'Saving model settings…' : 'Model settings saved.'}
            </output>
          )}
        </div>

        <div className="border-t border-[var(--stroke-divider)] pt-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Provider overrides</h3>
          {canAdministerProviderCredentials ? (
            <ProjectProviderOverrides projectId={projectId} />
          ) : (
            <p className="mt-0.5 text-xs text-[var(--text-tertiary)]">
              {administrationStatus === 'loading'
                ? 'Checking provider permissions…'
                : capabilities.provider_credentials.administration === 'disabled'
                  ? 'Provider overrides are unavailable on this deployment.'
                  : 'Provider overrides require deployment operator access.'}
            </p>
          )}
        </div>
      </div>
    </SettingsSection>
  );
}

function ProjectProviderOverrides({ projectId }: { projectId: string }) {
  const { saveProjectProviderConfig } = useProviderCommands();
  const { fetchProjectProviderSettings, fetchProvidersWithRoles, fetchProviders } =
    useProvidersSettingsData();
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [globalRoles, setGlobalRoles] = useState<RoleAssignment[]>([]);
  const [overriddenRoles, setOverriddenRoles] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ role: RoleGroup | 'reset'; error?: string } | null>(
    null
  );
  const [providerError, setProviderError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setProviderError(null);
      const [[data, roles], projectConfig] = await Promise.all([
        fetchProvidersWithRoles(),
        fetchProjectProviderSettings(projectId),
      ]);

      setGlobalRoles(roles);

      // Determine which roles are overridden at the project level
      const overridden = new Set<string>();
      if (projectConfig?.roles) {
        for (const r of projectConfig.roles) {
          overridden.add(r.role);
        }
      }
      setOverriddenRoles(overridden);

      // Apply project overrides to the provider ordering
      const effectiveRoles = [...roles];
      if (projectConfig?.roles) {
        for (const pr of projectConfig.roles) {
          const idx = effectiveRoles.findIndex((r) => r.role === pr.role);
          if (idx >= 0) {
            effectiveRoles[idx] = pr;
          } else {
            effectiveRoles.push(pr);
          }
        }
      }

      setProviders(reorderByRoles(data, effectiveRoles));
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : 'Failed to load provider overrides.');
    } finally {
      setLoading(false);
    }
  }, [fetchProjectProviderSettings, fetchProvidersWithRoles, projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleReorder = async (role: RoleGroup, oldIndex: number, newIndex: number) => {
    if (saving) return;
    setFeedback({ role });
    setProviderError(null);
    const configured = providers.filter((p) => p.role === role && p.configured);
    const reordered = arrayMove(configured, oldIndex, newIndex);

    // Update state optimistically
    setProviders((prev) => {
      const others = prev.filter((p) => p.role !== role);
      const unconfigured = prev.filter((p) => p.role === role && !p.configured);
      return [...others, ...reordered, ...unconfigured].sort((a, b) => {
        const roleOrder = Object.keys(ROLE_LABELS);
        const rA = roleOrder.indexOf(a.role);
        const rB = roleOrder.indexOf(b.role);
        if (rA !== rB) return rA - rB;
        if (a.configured !== b.configured) return a.configured ? -1 : 1;
        return 0;
      });
    });

    setOverriddenRoles((prev) => new Set([...prev, role]));

    // Save project-level config
    // Note: we use `reordered` (not `providers` state) to avoid stale closure
    try {
      setSaving(true);
      const newOverridden = new Set([...overriddenRoles, role]);

      // Build config from current providers snapshot, overriding the reordered role
      const projectRoles: RoleAssignment[] = [];
      for (const r of Object.keys(ROLE_LABELS) as RoleGroup[]) {
        if (!newOverridden.has(r)) continue;
        if (r === role) {
          // Use the freshly reordered list
          projectRoles.push({
            role: r,
            provider_ids: reordered.map((p) => p.id),
          });
        } else {
          // Use existing providers state for other overridden roles
          projectRoles.push({
            role: r,
            provider_ids: providers.filter((p) => p.role === r && p.configured).map((p) => p.id),
          });
        }
      }

      await saveProjectProviderConfig(projectId, { roles: projectRoles });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save provider overrides.';
      setProviders(providers);
      setOverriddenRoles(overriddenRoles);
      await loadData();
      setFeedback({ role, error: message });
    } finally {
      setSaving(false);
    }
  };

  const handleResetToGlobal = async () => {
    if (saving) return;
    setFeedback({ role: 'reset' });
    try {
      setSaving(true);
      setProviderError(null);
      await saveProjectProviderConfig(projectId, null);
      setOverriddenRoles(new Set());
      // Reload with global defaults
      const data = await fetchProviders();
      setProviders(reorderByRoles(data, globalRoles));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to reset provider overrides.';
      await loadData();
      setFeedback(null);
      setProviderError(message);
    } finally {
      setSaving(false);
    }
  };

  const grouped = groupByRole(providers);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <p className="mt-0.5 text-xs text-[var(--text-tertiary)]">
          Providers are listed in fallback order, first choice at the top. Drag to save a new order
          for this repository.
          {feedback?.role === 'reset' && (
            <output className="ml-2 text-[var(--status-success)]">
              {saving ? 'Resetting…' : 'Global order restored.'}
            </output>
          )}
        </p>
        {overriddenRoles.size > 0 ? (
          <button
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium',
              'border border-[var(--stroke-default)]',
              'text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
              'hover:bg-[var(--hover-bg)] transition-colors',
              'disabled:cursor-not-allowed disabled:opacity-50'
            )}
            disabled={saving || loading}
            onClick={handleResetToGlobal}
            type="button"
          >
            <RotateCcw className="size-3" />
            Reset to global
          </button>
        ) : null}
      </div>
      {providerError ? (
        <p className="mb-3 text-xs text-[var(--status-error)]" role="alert">
          {providerError}
        </p>
      ) : null}
      {loading ? (
        <div className="flex h-20 items-center justify-center">
          <Loader2 className="size-4 animate-spin text-[var(--text-tertiary)]" />
        </div>
      ) : (
        <div className="space-y-6">
          {(Object.keys(ROLE_LABELS) as RoleGroup[]).map((role) => {
            const roleProviders = grouped[role] ?? [];
            if (roleProviders.length === 0) return null;
            return (
              <SortableRoleGroup
                isOverridden={overriddenRoles.has(role)}
                saving={saving}
                feedback={feedback?.role === role ? feedback : undefined}
                key={role}
                onReorder={handleReorder}
                providers={roleProviders}
                role={role}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

// ────────────────────────────────────────────────────────────
// Helpers
// ────────────────────────────────────────────────────────────

function groupByRole(providers: ProviderInfo[]): Record<RoleGroup, ProviderInfo[]> {
  return providers.reduce(
    (acc, p) => {
      const role = p.role as RoleGroup;
      if (!acc[role]) acc[role] = [];
      acc[role].push(p);
      return acc;
    },
    {} as Record<RoleGroup, ProviderInfo[]>
  );
}

function reorderByRoles(providers: ProviderInfo[], roles: RoleAssignment[]): ProviderInfo[] {
  const roleMap = new Map<string, string[]>();
  for (const r of roles) {
    roleMap.set(r.role, r.provider_ids);
  }

  const result: ProviderInfo[] = [];
  const used = new Set<string>();

  for (const role of Object.keys(ROLE_LABELS)) {
    const order = roleMap.get(role) ?? [];
    const roleProviders = providers.filter((p) => p.role === role);

    for (const id of order) {
      const p = roleProviders.find((rp) => rp.id === id);
      if (p && !used.has(p.id)) {
        result.push(p);
        used.add(p.id);
      }
    }

    for (const p of roleProviders) {
      if (!used.has(p.id)) {
        result.push(p);
        used.add(p.id);
      }
    }
  }

  return result;
}
