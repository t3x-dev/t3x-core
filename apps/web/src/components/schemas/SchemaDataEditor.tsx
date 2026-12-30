'use client';

import type { StudioCandidate, StudioPreview } from '@t3x-dev/api-client';
import type { YValue } from '@t3x-dev/yops';
import { canonicalJson } from '@t3x-dev/yops/canonical';
import {
  BookOpen,
  Box,
  ChevronDown,
  FilePlus2,
  FileText,
  ListTree,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from 'react';
import { StartChoice, StartRow } from '@/components/project/RepositoryStart';
import { StructureTreeRow, visibleTreeRows } from '@/components/structure/StructureTree';
import tree from '@/components/structure/StructureTree.module.css';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { fieldConstraintCount } from '@/domain/schemas/fieldValidation';
import { type SchemaRowChanges, schemaFieldTypeLabels } from '@/domain/schemas/fieldWords';
import {
  addSchemaField,
  changeSchemaField,
  importSchemaField,
  moveSchemaField,
  type SchemaDefinition,
  type SchemaFieldRow,
  SchemaNameConflict,
  schemaFieldRows,
} from '@/domain/schemas/schemaFieldEditing';
import { type SchemaSourcePin, schemaNodeProvenance } from '@/domain/schemas/schemaProvenance';
import type { SchemaSection } from '@/domain/schemas/schemaSections';
import {
  pruneSchemaMappings,
  type SchemaSourceMappings,
  transferSchemaMappings,
} from '@/domain/schemas/schemaSourceMappings';
import { schemaSourceRelations } from '@/domain/schemas/schemaSourceRelations';
import type { SchemaSourceIdentity } from '@/hooks/schemas/useSchemaSourceIdentities';
import type { SchemaSaveState } from '@/types/schemas';
import { markNavigationTiming } from '@/utils/navigationTiming';
import { EditButton } from './EditButton';
import styles from './SchemaDataEditor.module.css';
import {
  SchemaDefinitionStructure,
  SchemaFieldName,
  SchemaFieldProperties,
  SchemaFieldValidation,
} from './SchemaDefinitionStructure';
import { SchemaDetailsPanel } from './SchemaDetailsPanel';
import overlay from './SchemaEditorOverlay.module.css';
import { SchemaEditorSelect } from './SchemaEditorSelect';
import { SchemaFieldFacts } from './SchemaFieldFacts';
import { SchemaFieldTree } from './SchemaFieldTree';
import { SchemaFieldValueTest } from './SchemaFieldValueTest';
import type { SchemaSourceItem } from './SchemaModuleSource';
import { SchemaRelations } from './SchemaRelations';
import { SchemaRow } from './SchemaRow';
import { SchemaRules } from './SchemaRules';
import { SchemaSourceBadge } from './SchemaSourceBadge';
import { type SchemaEditorNavigation, useSchemaNavigationGuard } from './useSchemaNavigationGuard';

function schemaEditorValueKey(definition: SchemaDefinition, mappings: SchemaSourceMappings) {
  const origins = mappings
    .filter(
      (entry) =>
        entry.source ||
        entry.path.length !== entry.from.length ||
        entry.path.some((key, index) => key !== entry.from[index])
    )
    .map((entry) => canonicalJson(entry as YValue))
    .sort();
  // Mapping order and a local move back to its original path do not change the saved value.
  return canonicalJson({ definition, origins } as YValue);
}

/** Keeps a press on a control from closing the row that it is in. */
function Control({ children }: { children: ReactNode }) {
  return (
    <span
      role="presentation"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </span>
  );
}

export function SchemaDataEditor({
  navigationRef,
  focusSemanticPath,
  onActiveField,
  onRevealError,
  studioSection,
  changes,
  onShowRules,
  onShowStructure,
  ruleField,
  onInvalidArea,
  showSaveAction = true,
  externalActions = false,
  workbenchFooter = false,
  onActionsAvailabilityChange,
  onSaveAvailabilityChange,
  autoSave = false,
  autoSavePaused = false,
  onSaveStateChange,
  sources,
  browseHref,
  sourceManagement,
  sourceFeedback,
  provenance,
  sourceIdentities = {},
  wholeSchemaSource,
  onValidationChange,
  initialDefinition,
  definitionReceivedAt,
  initiallyDirty = false,
  onCreateBlank,
  revisionKey,
  pending = false,
  loading = true,
  previewError,
  previewErrorAction,
  previewErrorExplained = false,
  onRetry,
  onPreview,
  onSave,
  onDirtyChange,
  onDiscard,
  disabledReason,
  projectId,
  baseDefinition,
  initialSourceMappings = [],
}: {
  navigationRef?: RefObject<SchemaEditorNavigation | null>;
  focusSemanticPath?: string;
  onRevealError?: () => void;
  studioSection?: SchemaSection;
  /** How each row differs from the committed schema. */
  changes?: SchemaRowChanges['rows'];
  onShowRules?: (path?: string) => void;
  onShowStructure?: () => void;
  ruleField?: string;
  onInvalidArea?: (area: SchemaSection) => void;
  onActiveField?: (field: string | undefined) => void;
  showSaveAction?: boolean;
  externalActions?: boolean;
  workbenchFooter?: boolean;
  onActionsAvailabilityChange?: (availability: {
    undo: boolean;
    rules: boolean;
    discard: boolean;
  }) => void;
  onSaveAvailabilityChange?: (available: boolean) => void;
  autoSave?: boolean;
  autoSavePaused?: boolean;
  onSaveStateChange?: (state: SchemaSaveState) => void;
  onValidationChange?: (invalid: boolean) => void;
  sources?: StudioCandidate[];
  browseHref?: string;
  sourceManagement?: ReactNode;
  sourceFeedback?: string;
  provenance?: Pick<StudioPreview, 'schema' | 'origins' | 'sources' | 'nodeProvenance'>;
  sourceIdentities?: Record<string, SchemaSourceIdentity>;
  wholeSchemaSource?: SchemaSourcePin;
  initialDefinition?: SchemaDefinition;
  definitionReceivedAt?: number;
  initiallyDirty?: boolean;
  onCreateBlank?: () => void;
  revisionKey: string;
  pending?: boolean;
  loading?: boolean;
  previewError?: string;
  previewErrorAction?: ReactNode;
  /** The page already says what is wrong and where. */
  previewErrorExplained?: boolean;
  onRetry?: () => void;
  disabledReason?: string;
  projectId?: string;
  baseDefinition?: SchemaDefinition;
  initialSourceMappings?: SchemaSourceMappings;
  onPreview: (definition: SchemaDefinition, mappings?: SchemaSourceMappings) => void;
  onSave: (
    definition: SchemaDefinition,
    intent: string,
    mappings?: SchemaSourceMappings
  ) => Promise<void | { revisionKey: string }>;
  onDirtyChange: (dirty: boolean) => void;
  onDiscard: () => void;
}) {
  const overlayId = useId();
  const [definition, setDefinition] = useState<SchemaDefinition>();
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string>();
  /** Whether the opened row shows its inputs. Opening a row only reads it. */
  const [editing, setEditing] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');
  const [panel, setPanel] = useState<'properties' | 'rules'>('properties');
  const [fieldError, setFieldError] = useState<string>();
  const [rulesError, setRulesError] = useState<string>();
  const [relationError, setRelationError] = useState<string>();
  const inRelations = studioSection === 'Relations';
  const inRules = studioSection === 'Rules';
  const editorRoot = useRef<HTMLElement>(null);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState('');
  const [resetKey, setResetKey] = useState(0);
  const [intent, setIntent] = useState('Edit Schema fields.');
  const [intentOpen, setIntentOpen] = useState(false);
  const intentInput = useRef<HTMLTextAreaElement>(null);
  const [addKind, setAddKind] = useState<'node' | 'slot'>();
  const [addParent, setAddParent] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveFailure, setSaveFailure] = useState<SchemaSaveState>();
  const [savedOnce, setSavedOnce] = useState(false);
  const [sourceMappings, setSourceMappings] = useState<SchemaSourceMappings>([]);
  const [history, setHistory] = useState<
    Array<{ definition: SchemaDefinition; mappings: SchemaSourceMappings; selected?: string }>
  >([]);
  const [conflict, setConflict] = useState<{
    row: SchemaFieldRow;
    target: SchemaFieldRow | null;
    item?: SchemaSourceItem;
  }>();
  const [conflictName, setConflictName] = useState('');
  const [conflictError, setConflictError] = useState('');
  const loaded = useRef<string | undefined>(undefined);
  const acknowledgedFrom = useRef<string | undefined>(undefined);
  const savedValue = useRef<{ key: string; needsInitialSave: boolean } | undefined>(undefined);
  const validationError = fieldError || rulesError || relationError;
  useEffect(() => {
    onInvalidArea?.(
      relationError ? 'Relations' : rulesError && studioSection ? 'Rules' : 'Structure'
    );
  }, [relationError, rulesError, studioSection, onInvalidArea]);
  const busy = pending || (!autoSave && saving) || !definition;
  const stale = dirty && !(autoSave && loading) && loaded.current !== revisionKey;
  const saveConflict = stale || saveFailure?.status === 'conflict';
  const latestEdit = useRef({ definition, sourceMappings, intent });
  latestEdit.current = { definition, sourceMappings, intent };
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (autoSave && (saving || loading || revisionKey === acknowledgedFrom.current)) return;
    if (!initialDefinition || dirty || loaded.current === revisionKey) return;
    loaded.current = revisionKey;
    savedValue.current = {
      key: schemaEditorValueKey(initialDefinition, initialSourceMappings),
      needsInitialSave: initiallyDirty,
    };
    setDefinition(structuredClone(initialDefinition));
    setDirty(initiallyDirty);
    setSourceMappings(structuredClone(initialSourceMappings));
    setHistory([]);
  }, [
    initialDefinition,
    revisionKey,
    dirty,
    initialSourceMappings,
    initiallyDirty,
    loading,
    autoSave,
    saving,
  ]);
  useEffect(() => {
    if (!definition || loaded.current !== revisionKey) return;
    markNavigationTiming('schemas', 'data');
    const frame = requestAnimationFrame(() => markNavigationTiming('schemas', 'ready'));
    return () => cancelAnimationFrame(frame);
  }, [definition, revisionKey]);
  const measuredDefinition = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !definition ||
      loaded.current !== revisionKey ||
      definitionReceivedAt === undefined ||
      measuredDefinition.current === definitionReceivedAt ||
      typeof performance.measure !== 'function'
    )
      return;
    const frame = requestAnimationFrame(() => {
      measuredDefinition.current = definitionReceivedAt;
      performance.measure('t3x:schema-definition-to-editor-frame', {
        start: definitionReceivedAt,
        end: performance.now(),
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [definition, definitionReceivedAt, revisionKey]);
  useEffect(() => {
    onValidationChange?.(!!validationError);
  }, [validationError, onValidationChange]);
  useEffect(() => {
    onDirtyChange(dirty || Boolean(validationError) || saving);
  }, [dirty, validationError, saving, onDirtyChange]);
  useEffect(() => {
    if (!dirty && !validationError && !saving) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, validationError, saving]);

  const rows = useMemo(() => (definition ? schemaFieldRows(definition) : []), [definition]);
  const nodeCount = rows.filter((row) => row.kind === 'node').length;
  const fieldCount = rows.length - nodeCount;
  const sourceRows = useMemo(
    () =>
      new Map((provenance ? schemaFieldRows(provenance.schema) : []).map((row) => [row.path, row])),
    [provenance?.schema]
  );
  const sourceRelations = useMemo(
    () =>
      workbenchFooter
        ? schemaSourceRelations(rows, sourceMappings, provenance, baseDefinition, wholeSchemaSource)
        : undefined,
    [workbenchFooter, rows, sourceMappings, provenance, baseDefinition, wholeSchemaSource]
  );
  const renderSource = (row: SchemaFieldRow) => (
    <SchemaSourceBadge
      variant={workbenchFooter ? 'label' : 'icon'}
      path={row.semanticPath}
      identities={sourceIdentities}
      provenance={schemaNodeProvenance(
        row,
        sourceRows.get(row.path),
        provenance?.origins,
        provenance?.sources ?? [],
        wholeSchemaSource,
        provenance?.nodeProvenance
      )}
    />
  );
  const visible = useMemo(() => {
    if (!query.trim()) return visibleTreeRows(rows, collapsed);
    const matches = new Set(
      rows
        .filter((row) =>
          `${row.semanticPath} ${row.definition.description ?? ''}`
            .toLowerCase()
            .includes(query.toLowerCase())
        )
        .map((row) => row.path)
    );
    for (const row of [...rows].reverse())
      if (matches.has(row.path) && row.parentPath) matches.add(row.parentPath);
    return rows.filter((row) => matches.has(row.path));
  }, [rows, collapsed, query]);
  const revealField = useRef<string | undefined>(undefined);
  const lastFocus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focusSemanticPath || lastFocus.current === focusSemanticPath) return;
    if (openField(focusSemanticPath)) lastFocus.current = focusSemanticPath;
  }, [focusSemanticPath, rows]);
  function openField(path: string) {
    const row = rows.find((item) => item.semanticPath === path);
    if (!row) return false;
    revealField.current = row.path;
    setSelected(row.path);
    setEditing(false);
    setPanel('properties');
    setQuery('');
    setCollapsed({});
    return true;
  }
  const active = rows.find((row) => row.path === selected);
  useEffect(() => {
    if (
      (!studioSection || studioSection === 'Structure') &&
      selected &&
      revealField.current === selected
    ) {
      const element = editorRoot.current?.querySelector<HTMLElement>(
        '[aria-selected="true"][data-selected]'
      );
      if (element) {
        element.scrollIntoView?.({ block: 'nearest' });
        revealField.current = undefined;
      }
    }
    if (definition && (!focusSemanticPath || active || !lastFocus.current || !revealField.current))
      onActiveField?.(active?.semanticPath);
  }, [selected, active?.semanticPath, onActiveField, definition, focusSemanticPath, studioSection]);

  function transfer(
    row: SchemaFieldRow,
    target: SchemaFieldRow | null,
    item?: SchemaSourceItem,
    name = row.name
  ) {
    if (!definition || !row) return;
    try {
      const location = target
        ? [...target.location, row.kind === 'slot' ? 'slots' : 'children', name]
        : ['nodes', name];
      const next = item
        ? importSchemaField(definition, item.preview.schema, row, target, name).definition
        : moveSchemaField(definition, row, target, name);
      if (next === definition) return;
      const mappings = transferSchemaMappings(
        sourceMappings,
        item?.preview.schema ?? definition,
        row,
        location,
        item ? { candidateId: item.candidateId, schemaHash: item.preview.schemaHash } : undefined,
        baseDefinition ?? initialDefinition
      );
      change(next, mappings);
      setSelected(JSON.stringify(location));
      if (item) setEditing(false);
      setConflict(undefined);
      if (target) setCollapsed((current) => ({ ...current, [target.path]: false }));
      setNotice(
        `${item ? 'Imported' : 'Moved'} ${row.semanticPath} to ${target?.semanticPath ?? 'the root'}.`
      );
    } catch (cause) {
      if (cause instanceof SchemaNameConflict) {
        setConflict({ row, target, item });
        if (!conflict) setConflictName(`${row.name}_copy`);
        setConflictError(cause.message);
      } else if (conflict)
        setConflictError(cause instanceof Error ? cause.message : 'Could not move this item.');
      else setError(cause instanceof Error ? cause.message : 'Could not move this item.');
    }
  }
  function move(path: string, target: SchemaFieldRow | null) {
    const row = rows.find((item) => item.path === path);
    if (row) transfer(row, target);
  }
  function select(row: SchemaFieldRow) {
    if (validationError) return;
    if (row.path !== selected) setEditing(false);
    setSelected(row.path);
    setPanel('properties');
  }

  function inspectField(path: string) {
    if (validationError) {
      onRevealError?.();
      return;
    }
    const row = rows.find((item) => item.semanticPath === path);
    if (!row) return;
    if (!visible.includes(row)) {
      setQuery('');
      setCollapsed((prev) => {
        const next = { ...prev };
        let parent = row.parentPath;
        while (parent) {
          delete next[parent];
          parent = rows.find((item) => item.path === parent)?.parentPath ?? null;
        }
        return next;
      });
    }
    revealField.current = row.path;
    select(row);
    onShowStructure?.();
  }
  function change(next: SchemaDefinition, mappings = sourceMappings) {
    if (definition)
      setHistory((current) => [
        ...current.slice(-29),
        { definition, mappings: sourceMappings, selected },
      ]);
    const retained = pruneSchemaMappings(mappings, next);
    setSourceMappings(retained);
    setDefinition(next);
    setDirty(hasUnsavedChanges(next, retained));
    setError(undefined);
    setNotice('');
    onPreview(next, retained);
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    setHistory((current) => current.slice(0, -1));
    setDefinition(previous.definition);
    setSourceMappings(previous.mappings);
    setSelected(previous.selected);
    setDirty(hasUnsavedChanges(previous.definition, previous.mappings));
    setError(undefined);
    setNotice('Undid the last definition change.');
    setResetKey((value) => value + 1);
    onPreview(previous.definition, previous.mappings);
  }
  function hasUnsavedChanges(next: SchemaDefinition, mappings: SchemaSourceMappings) {
    return (
      savedValue.current?.needsInitialSave === true ||
      schemaEditorValueKey(next, mappings) !== savedValue.current?.key
    );
  }
  function update(
    row: SchemaFieldRow,
    name: string,
    value: SchemaDefinition | undefined,
    required = row.required
  ) {
    if (!definition) return false;
    try {
      const next = changeSchemaField(definition, row, name, value, required);
      change(
        next,
        value !== undefined && name !== row.name
          ? transferSchemaMappings(
              sourceMappings,
              definition,
              row,
              [...row.location.slice(0, -1), name],
              undefined,
              baseDefinition ?? initialDefinition
            )
          : sourceMappings
      );
      if (value === undefined) setSelected(undefined);
      else if (selected === row.path)
        setSelected(JSON.stringify([...row.location.slice(0, -1), name]));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update this field.');
      return false;
    }
  }
  function add(parent: SchemaFieldRow | null, kind: 'node' | 'slot') {
    if (!definition) return;
    try {
      const result = addSchemaField(definition, parent, kind);
      change(result.definition);
      setSelected(result.path);
      setEditing(true);
      setQuery('');
      setPanel('properties');
      if (parent) setCollapsed((current) => ({ ...current, [parent.path]: false }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not add a field.');
    }
  }
  async function save() {
    if (
      !definition ||
      busy ||
      savingRef.current ||
      validationError ||
      stale ||
      disabledReason ||
      (autoSave && (loading || previewError))
    )
      return false;
    savingRef.current = true;
    setSaving(true);
    setSaveFailure(undefined);
    setError(undefined);
    try {
      const saved = await onSave(
        definition,
        intent.trim() || 'Edit Schema fields.',
        sourceMappings
      );
      if (!alive.current) return false;
      savedValue.current = {
        key: schemaEditorValueKey(definition, sourceMappings),
        needsInitialSave: false,
      };
      if (saved) {
        acknowledgedFrom.current = revisionKey;
        loaded.current = saved.revisionKey;
      }
      const latest = latestEdit.current;
      const caughtUp =
        !!latest.definition &&
        schemaEditorValueKey(latest.definition, latest.sourceMappings) === savedValue.current.key;
      setDirty(!caughtUp);
      setSavedOnce(true);
      if (caughtUp && !autoSave) setHistory([]);
      setNotice('Schema changes saved. Not committed.');
      return caughtUp;
    } catch (cause) {
      if (!alive.current) return false;
      const message = cause instanceof Error ? cause.message : 'Could not save the schema.';
      setSaveFailure({
        status:
          cause && typeof cause === 'object' && 'code' in cause && cause.code === 'CONFLICT'
            ? 'conflict'
            : 'failed',
        message,
      });
      return false;
    } finally {
      savingRef.current = false;
      if (alive.current) setSaving(false);
    }
  }

  function discard() {
    if (!initialDefinition || savingRef.current) return;
    setDirty(false);
    setFieldError(undefined);
    setRulesError(undefined);
    setRelationError(undefined);
    setError(undefined);
    setSaveFailure(undefined);
    setNotice('');
    setHistory([]);
    setConflict(undefined);
    setSelected(undefined);
    setEditing(false);
    loaded.current = undefined;
    setDefinition(undefined);
    setResetKey((value) => value + 1);
    onDiscard();
  }
  const canSave =
    !!definition &&
    !busy &&
    !saving &&
    dirty &&
    !validationError &&
    !stale &&
    !disabledReason &&
    (!autoSave || (!loading && !previewError));
  const saveCurrent = useRef(save);
  saveCurrent.current = save;
  useEffect(() => {
    if (!autoSave || autoSavePaused || !canSave || saveFailure) return;
    const timer = window.setTimeout(() => void saveCurrent.current(), 800);
    return () => window.clearTimeout(timer);
  }, [autoSave, autoSavePaused, canSave, saveFailure, definition, sourceMappings, intent]);
  useEffect(() => {
    onSaveStateChange?.(
      saving
        ? { status: 'saving' }
        : stale
          ? {
              status: 'conflict',
              message: 'The schema changed elsewhere. Keep your input and reload before saving.',
            }
          : (saveFailure ??
            (dirty || validationError
              ? { status: 'unsaved', message: validationError }
              : { status: savedOnce ? 'saved' : 'idle' }))
    );
  }, [saving, stale, saveFailure, dirty, validationError, savedOnce, onSaveStateChange]);
  useEffect(() => {
    onSaveAvailabilityChange?.(canSave);
  }, [canSave, onSaveAvailabilityChange]);
  const canUndo = !busy && !!history.length && !validationError && !stale;
  const canOpenRules = !busy && !validationError;
  const canDiscard = !busy && !saving && (dirty || !!validationError);
  useEffect(() => {
    onActionsAvailabilityChange?.({ undo: canUndo, rules: canOpenRules, discard: canDiscard });
  }, [canUndo, canOpenRules, canDiscard, onActionsAvailabilityChange]);
  function focusError() {
    const input = editorRoot.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (!input) return;
    for (let parent = input.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    input.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    input.focus({ preventScroll: true });
  }
  const navigation = useSchemaNavigationGuard({
    conflict: saveConflict,
    invalid: validationError
      ? { message: validationError, locate: onRevealError ?? focusError }
      : undefined,
    dirty: dirty || Boolean(validationError) || saving,
    canSave,
    save,
    discard,
    pending: saving,
  });
  useEffect(() => {
    if (!navigationRef) return;
    navigationRef.current = {
      requestNavigation: navigation.requestNavigation,
      save,
      focusError,
      openField,
      undo: () => {
        if (canUndo) undo();
      },
      openRules: () => {
        if (canOpenRules) onShowRules ? onShowRules() : setPanel('rules');
      },
      describeChanges: () => {
        if (workbenchFooter) {
          const disclosure = intentInput.current?.closest('details');
          if (disclosure) disclosure.open = true;
          intentInput.current?.focus();
        } else setIntentOpen(true);
      },
      discard: () => {
        if (canDiscard) discard();
      },
    };
    return () => {
      navigationRef.current = null;
    };
  });

  const locked = busy || !!disabledReason || !!validationError || stale;
  const schemaUnavailable = workbenchFooter && !definition;
  const schemaEmpty = workbenchFooter && !!definition && !rows.length && panel === 'properties';
  const emptyContent =
    !definition &&
    workbenchFooter &&
    !previewError &&
    !loading &&
    !disabledReason &&
    onCreateBlank ? (
      <StartRow icon={FilePlus2} title="No schema yet">
        {browseHref && (
          <Link href={browseHref} prefetch={false}>
            Import schema
          </Link>
        )}
        <button type="button" data-primary onClick={onCreateBlank}>
          Create schema
        </button>
      </StartRow>
    ) : !definition ? (
      <div className={styles.emptyState}>
        {previewError ? (
          <Alert
            title="Could not load Schema"
            tone="error"
            actions={
              previewErrorAction ??
              (onRetry ? (
                <Button size="sm" variant="outline" onClick={onRetry}>
                  Retry
                </Button>
              ) : undefined)
            }
          >
            <p>{previewError}</p>
          </Alert>
        ) : loading ? (
          <output>Loading Schema definition…</output>
        ) : disabledReason ? (
          <output>{disabledReason}</output>
        ) : onCreateBlank ? (
          <>
            <strong>This workspace has no schema</strong>
            <p>Start from scratch or import a published schema.</p>
            <div className={styles.emptyActions}>
              <Button size="sm" onClick={onCreateBlank}>
                Create schema
              </Button>
              {browseHref ? (
                <Button size="sm" variant="canvas-outline" asChild>
                  <Link href={browseHref}>Import schema</Link>
                </Button>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <p>Schema definition unavailable.</p>
            {onRetry ? (
              <Button size="sm" variant="canvas-outline" onClick={onRetry}>
                Retry
              </Button>
            ) : null}
          </>
        )}
      </div>
    ) : schemaEmpty ? (
      <StartChoice
        icon={ListTree}
        title="No nodes yet"
        control={
          <button type="button" data-primary disabled={locked} onClick={() => add(null, 'node')}>
            Add node
          </button>
        }
      >
        A node groups related fields, such as a task’s title and owner.
      </StartChoice>
    ) : undefined;
  const nameInput = (row: SchemaFieldRow) => (
    <SchemaFieldName
      label={`Name ${row.semanticPath}`}
      name={row.name}
      names={rows
        .filter(
          (item) =>
            JSON.stringify(item.location.slice(0, -1)) === JSON.stringify(row.location.slice(0, -1))
        )
        .map((item) => item.name)}
      onChange={(name) => update(row, name, row.definition)}
    />
  );
  const typeSelect = (row: SchemaFieldRow) => (
    <select
      aria-label={`Type ${row.semanticPath}`}
      value={String(row.definition.type ?? '')}
      onChange={(event) => {
        const next = { ...row.definition };
        if (event.target.value) next.type = event.target.value;
        else delete next.type;
        update(row, row.name, next);
      }}
    >
      <option value="">Any type</option>
      {['string', 'number', 'integer', 'boolean', 'array', 'object', 'null'].map((type) => (
        <option key={type} value={type}>
          {schemaFieldTypeLabels[type] ?? type}
        </option>
      ))}
    </select>
  );
  const requiredBox = (row: SchemaFieldRow) => (
    <input
      type="checkbox"
      aria-label={`Required ${row.semanticPath}`}
      checked={row.required}
      onChange={(event) => update(row, row.name, row.definition, event.target.checked)}
    />
  );
  const rowActions = (row: SchemaFieldRow) => (
    <span className={`${tree.actions} ${styles.fieldActions}`}>
      {row.kind === 'node' ? (
        <button
          type="button"
          aria-label={`Add to ${row.semanticPath}`}
          title="Add field"
          disabled={locked}
          onClick={(event) => {
            event.stopPropagation();
            add(row, 'slot');
          }}
        >
          <Plus size={14} aria-hidden="true" />
        </button>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions for ${row.semanticPath}`}
            disabled={locked}
            onClick={(event) => event.stopPropagation()}
          >
            <MoreHorizontal size={14} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
          {row.kind === 'node' ? (
            <>
              <DropdownMenuItem onSelect={() => add(row, 'slot')}>
                <Plus size={14} /> Add field
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={row.definition.repeated === true || row.definition.children === 'any'}
                onSelect={() => add(row, 'node')}
              >
                <Box size={14} /> Add section inside
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuItem
            className="text-[var(--status-error)]"
            onSelect={() => update(row, row.name, undefined)}
          >
            <Trash2 size={14} /> {row.kind === 'node' ? 'Delete section' : 'Delete field'}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
  /** The page's own row. Pressing it opens what it says. Only its Edit button shows the inputs. */
  const studioRow = (
    row: SchemaFieldRow,
    handle: ReactNode,
    selectRow: () => void,
    moveTo: ReactNode
  ) => {
    const open = selected === row.path;
    const edit = open && editing;
    return (
      <SchemaRow
        key={row.path}
        row={row}
        open={open}
        change={changes?.get(row.path)}
        expanded={row.expandable ? !collapsed[row.path] : undefined}
        onToggle={() => {
          if (!validationError)
            setCollapsed((current) => ({ ...current, [row.path]: !current[row.path] }));
        }}
        onOpen={() => {
          if (!open) selectRow();
          else if (!validationError) setSelected(undefined);
        }}
        name={
          edit ? (
            <span
              className={styles.rowName}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => event.stopPropagation()}
              role="presentation"
            >
              {nameInput(row)}
            </span>
          ) : undefined
        }
        controls={
          edit && (
            <>
              {row.kind === 'slot' && <Control>{typeSelect(row)}</Control>}
              <Control>
                <span className={styles.rowRequired}>{requiredBox(row)} Required</span>
              </Control>
            </>
          )
        }
        aside={
          <span className={styles.rowActions}>
            {handle}
            {rowActions(row)}
          </span>
        }
      >
        <div className={styles.rowDetails}>
          {!edit && <SchemaFieldFacts definition={row.definition} />}
          <div className={styles.rowTools}>
            <EditButton
              what={row.semanticPath}
              editing={edit}
              disabled={edit ? !!validationError : locked}
              onChange={setEditing}
            />
            {edit && row.kind === 'node' && (
              <Button
                size="sm"
                variant="canvas-outline"
                disabled={locked}
                onClick={() => add(row, 'slot')}
              >
                <Plus size={14} aria-hidden="true" /> Add field
              </Button>
            )}
            {edit && moveTo}
            {onShowRules && (
              <Button
                size="sm"
                variant="ghost"
                disabled={!!validationError}
                onClick={() => onShowRules(row.semanticPath)}
              >
                View related rules
              </Button>
            )}
            {(row.kind === 'node' || row.definition.type === 'object') && renderSource(row)}
          </div>
          {edit && (
            <SchemaFieldProperties
              key={row.path}
              studio
              ruleTest={
                row.kind === 'slot' ? (
                  <SchemaFieldValueTest
                    disclosure
                    definition={row.definition}
                    required={row.required}
                    path={row.semanticPath}
                  />
                ) : undefined
              }
              kind={row.kind}
              path={row.semanticPath}
              value={row.definition}
              onChange={(value) => update(row, row.name, value)}
            />
          )}
        </div>
      </SchemaRow>
    );
  };
  const toolbar = (
    <header className={styles.toolbar} hidden={schemaUnavailable}>
      <label className={styles.search}>
        {workbenchFooter ? <Search size={15} aria-hidden="true" /> : null}
        <input
          aria-label="Find a section or field"
          placeholder="Find a section or field…"
          value={query}
          disabled={busy || Boolean(validationError)}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {!workbenchFooter ? (
        <span>
          {nodeCount} {nodeCount === 1 ? 'node' : 'nodes'} · {fieldCount}{' '}
          {fieldCount === 1 ? 'field' : 'fields'}
        </span>
      ) : null}
      {!externalActions ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={!canOpenRules}
          onClick={() => setPanel('rules')}
        >
          Relationships & rules
        </Button>
      ) : null}
      <span className={styles.toolbarSpacer} />
      {showSaveAction ? (
        <Button
          size="sm"
          variant="canvas-outline"
          disabled={busy || !dirty || !!validationError || stale || !!disabledReason}
          onClick={() => void save()}
        >
          Save draft
        </Button>
      ) : null}
      {!externalActions ? (
        <Button variant="canvas-outline" size="sm" disabled={!canUndo} onClick={undo}>
          Undo
        </Button>
      ) : null}
      {workbenchFooter ? (
        <Button
          variant="canvas-outline"
          size="sm"
          disabled={locked}
          onClick={() => add(null, 'node')}
        >
          <Plus size={14} aria-hidden="true" /> Add section
        </Button>
      ) : (
        <Popover
          open={addOpen}
          onOpenChange={(open) => {
            setAddOpen(open);
            if (!open) setAddKind(undefined);
          }}
        >
          <PopoverTrigger asChild>
            <Button ref={addButton} variant="canvas-outline" size="sm" disabled={locked}>
              <Plus size={14} aria-hidden="true" /> Add <ChevronDown size={14} aria-hidden="true" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            align="end"
            sideOffset={8}
            collisionPadding={12}
            className={overlay.popover}
            aria-label={
              !addKind ? 'Add to schema' : addKind === 'slot' ? 'Add field' : 'Add section inside'
            }
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              addButton.current?.focus();
            }}
          >
            {!addKind ? (
              <div className="grid gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start"
                  onClick={() => {
                    add(null, 'node');
                    setAddOpen(false);
                  }}
                >
                  Top-level node
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start"
                  onClick={() => {
                    setAddParent(
                      active?.kind === 'node' ? active.path : (active?.parentPath ?? '')
                    );
                    setAddKind('node');
                  }}
                >
                  Child node…
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start"
                  onClick={() => {
                    setAddParent(
                      active?.kind === 'node' ? active.path : (active?.parentPath ?? '')
                    );
                    setAddKind('slot');
                  }}
                >
                  Field…
                </Button>
              </div>
            ) : (
              <>
                <div>
                  <h3 className={overlay.heading}>
                    {addKind === 'slot' ? 'Add field' : 'Add section inside'}
                  </h3>
                  <p className={overlay.description}>
                    Choose the node that will contain the new{' '}
                    {addKind === 'slot' ? 'field' : 'node'}.
                  </p>
                </div>
                <label className={overlay.field} htmlFor={`${overlayId}-parent`}>
                  Parent node
                  <SchemaEditorSelect
                    autoFocus
                    id={`${overlayId}-parent`}
                    aria-label="Parent node"
                    value={addParent}
                    onChange={(event) => setAddParent(event.target.value)}
                  >
                    <option value="">Choose a node</option>
                    {rows
                      .filter((row) => row.kind === 'node')
                      .map((row) => (
                        <option
                          key={row.path}
                          value={row.path}
                          disabled={
                            addKind === 'node' &&
                            (row.definition.repeated === true || row.definition.children === 'any')
                          }
                        >
                          {row.semanticPath}
                          {addKind === 'node' &&
                          (row.definition.repeated === true || row.definition.children === 'any')
                            ? ' — child nodes unavailable'
                            : ''}
                        </option>
                      ))}
                  </SchemaEditorSelect>
                </label>
                {!rows.some((row) => row.kind === 'node') ? (
                  <p className="text-sm">Add a top-level node first. Fields belong to nodes.</p>
                ) : null}
                <div className={overlay.actions}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAddKind(undefined);
                      setAddOpen(false);
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={!addParent || busy || !!validationError || stale}
                    onClick={() => {
                      const parent = rows.find((row) => row.path === addParent);
                      if (parent && addKind) {
                        add(parent, addKind);
                        setAddKind(undefined);
                        setAddOpen(false);
                      }
                    }}
                  >
                    Add {addKind === 'slot' ? 'field' : 'child node'}
                  </Button>
                </div>
              </>
            )}
          </PopoverContent>
        </Popover>
      )}
      {!externalActions ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label="Editing actions">
              <MoreHorizontal size={16} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!workbenchFooter ? (
              <DropdownMenuItem onSelect={() => setIntentOpen(true)}>
                Edit change description…
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem disabled={busy || (!dirty && !validationError)} onSelect={discard}>
              Discard all unsaved changes
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </header>
  );
  return (
    <section
      ref={editorRoot}
      aria-label="Schema data editor"
      className={styles.editor}
      data-schema-editor
      data-workbench-footer={workbenchFooter || undefined}
      data-schema-unavailable={schemaUnavailable || undefined}
      data-schema-empty={schemaEmpty || undefined}
    >
      {schemaUnavailable && sourceManagement && (sources?.length || previewError) ? (
        <div className={styles.emptyToolbar}>{sourceManagement}</div>
      ) : null}
      {workbenchFooter ? null : toolbar}
      {(saveConflict ? !externalActions : !!saveFailure) ? (
        <Alert
          title={saveConflict ? 'Schema changed elsewhere' : 'Could not save Schema'}
          tone="error"
          layout="banner"
          actions={
            saveConflict ? undefined : (
              <Button size="sm" variant="outline" disabled={!canSave} onClick={() => void save()}>
                Retry save
              </Button>
            )
          }
        >
          <p>
            {saveConflict
              ? 'Your edits are kept. Review the newer version before saving. To reload it, discard your local edits from More.'
              : 'Your edits are kept in this editor.'}
          </p>
          {saveFailure?.message ? (
            <details>
              <summary>Details</summary>
              <p>{saveFailure.message}</p>
            </details>
          ) : null}
        </Alert>
      ) : null}
      {error ? (
        <Alert title="Could not complete Schema edit" tone="error" layout="banner">
          <p>{error}</p>
        </Alert>
      ) : null}
      {definition && previewError && !previewErrorExplained ? (
        <Alert
          title="Could not refresh Schema"
          tone="error"
          layout="banner"
          actions={
            previewErrorAction ??
            (onRetry ? (
              <Button size="sm" variant="outline" onClick={onRetry}>
                Retry loading Schema
              </Button>
            ) : undefined)
          }
        >
          <p>The previous definition is still shown. Current edits are kept.</p>
          <details>
            <summary>Details</summary>
            <p>{previewError}</p>
          </details>
        </Alert>
      ) : null}
      {studioSection && (
        <fieldset
          hidden={!inRelations}
          className={styles.schemaSettings}
          disabled={busy || Boolean(fieldError || rulesError || disabledReason) || stale}
        >
          {definition ? (
            <SchemaFieldValidation key={resetKey} onValidationChange={setRelationError}>
              <SchemaRelations
                definition={definition}
                onChange={change}
                invalid={!!relationError}
              />
            </SchemaFieldValidation>
          ) : (
            <output>
              {loading
                ? 'Loading definition…'
                : 'Choose or create a definition in Structure to edit relationships.'}
            </output>
          )}
        </fieldset>
      )}
      {studioSection && (
        <fieldset
          hidden={!inRules}
          className={styles.schemaSettings}
          disabled={busy || Boolean(fieldError || relationError || disabledReason) || stale}
        >
          {definition ? (
            <SchemaFieldValidation key={resetKey} onValidationChange={setRulesError}>
              <SchemaRules
                definition={definition}
                onChange={change}
                onInspectField={inspectField}
                ruleField={ruleField}
                onRuleField={onShowRules}
                invalid={!!rulesError}
              />
            </SchemaFieldValidation>
          ) : (
            <output>
              {loading
                ? 'Loading definition…'
                : 'Choose or create a definition in Structure to edit rules.'}
            </output>
          )}
        </fieldset>
      )}
      <fieldset
        hidden={inRelations || inRules}
        className={styles.content}
        disabled={
          pending || (!autoSave && saving) || !!relationError || (!!studioSection && !!rulesError)
        }
      >
        <SchemaFieldValidation key={resetKey} onValidationChange={setFieldError}>
          <div className={styles.list}>
            <SchemaFieldTree
              studio={workbenchFooter}
              toolbar={workbenchFooter ? toolbar : undefined}
              unavailable={schemaUnavailable}
              footer={
                workbenchFooter && definition && rows.length > 0 ? (
                  <details className={styles.changeNote}>
                    <summary>
                      Change description <span>Optional</span>
                    </summary>
                    <label className={styles.changeDescription}>
                      <span>Change description</span>
                      <textarea
                        ref={intentInput}
                        aria-label="Schema change intent"
                        rows={1}
                        value={intent}
                        disabled={busy || !!disabledReason}
                        onChange={(event) => setIntent(event.target.value)}
                      />
                    </label>
                  </details>
                ) : undefined
              }
              emptyContent={emptyContent}
              rows={rows}
              visible={visible}
              selected={selected}
              relations={sourceRelations}
              sourceBase={baseDefinition}
              onReveal={(row) => {
                setQuery('');
                setCollapsed((current) => {
                  const next = { ...current };
                  let parent = row.parentPath;
                  while (parent) {
                    next[parent] = false;
                    parent = rows.find((item) => item.path === parent)?.parentPath ?? null;
                  }
                  return next;
                });
              }}
              disabled={locked}
              projectId={projectId}
              sources={sources}
              sourceFeedback={sourceFeedback}
              sourceManagement={
                (!workbenchFooter && browseHref) || sourceManagement ? (
                  <>
                    {browseHref ? (
                      <Button variant="canvas-ghost" size="sm" asChild>
                        <Link href={browseHref}>
                          <BookOpen size={14} aria-hidden="true" /> Browse schemas
                        </Link>
                      </Button>
                    ) : null}
                    {sourceManagement}
                  </>
                ) : undefined
              }
              onMove={move}
              onImport={(item, target) => transfer(item.row, target, item)}
              onSelect={select}
              renderRow={(row, handle, selectRow, moveTo) =>
                workbenchFooter ? (
                  studioRow(row, handle, selectRow, moveTo)
                ) : (
                  <StructureTreeRow
                    editable
                    key={row.path}
                    path={row.semanticPath}
                    depth={row.depth}
                    kind={row.kind === 'slot' ? 'scalar' : 'mapping'}
                    expanded={row.expandable ? !collapsed[row.path] : undefined}
                    selected={selected === row.path}
                    onSelect={selectRow}
                    onToggle={() => {
                      if (!validationError)
                        setCollapsed((current) => ({ ...current, [row.path]: !current[row.path] }));
                    }}
                    icon={
                      row.kind === 'node' ? (
                        <Box aria-hidden="true" />
                      ) : (
                        <FileText aria-hidden="true" />
                      )
                    }
                    leading={
                      <>
                        {handle}
                        {row.kind === 'node' || row.definition.type === 'object'
                          ? renderSource(row)
                          : null}
                      </>
                    }
                    iconTitle={row.kind}
                    label={
                      <span className={styles.fieldIdentity}>
                        <span
                          className={styles.fieldName}
                          onFocus={selectRow}
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                          role="presentation"
                        >
                          {nameInput(row)}
                        </span>
                        {row.kind === 'slot' && fieldConstraintCount(row.definition) > 0 ? (
                          <span className={styles.ruleCount}>
                            {fieldConstraintCount(row.definition)}{' '}
                            {fieldConstraintCount(row.definition) === 1 ? 'rule' : 'rules'}
                          </span>
                        ) : null}
                      </span>
                    }
                    preview={
                      <span
                        className={styles.inline}
                        onFocus={selectRow}
                        onClick={(event) => {
                          event.stopPropagation();
                          selectRow();
                        }}
                        onKeyDown={(event) => event.stopPropagation()}
                        role="presentation"
                      >
                        <span className={styles.fieldSummary}>
                          <span>
                            {row.kind === 'slot'
                              ? (schemaFieldTypeLabels[String(row.definition.type)] ??
                                String(row.definition.type || 'Any type'))
                              : row.definition.repeated
                                ? 'Repeatable node'
                                : 'Node'}
                          </span>
                          <span className={styles.requiredColumn}>
                            {row.required ? 'Required' : 'Optional'}
                          </span>
                        </span>
                        <span className={styles.fieldControls}>
                          {row.kind === 'slot' ? (
                            typeSelect(row)
                          ) : (
                            <span>{row.definition.repeated ? 'Repeatable node' : 'Node'}</span>
                          )}
                          <span className={styles.requiredColumn}>{requiredBox(row)}</span>
                        </span>
                      </span>
                    }
                    actions={rowActions(row)}
                  />
                )
              }
            />
          </div>
          {workbenchFooter ? null : (
            <SchemaDetailsPanel
              ariaLabel={panel === 'rules' ? 'Schema relations and rules' : 'Schema properties'}
              title={
                panel === 'rules'
                  ? 'Relationships & rules'
                  : active?.kind === 'node'
                    ? 'Node settings'
                    : active
                      ? 'Field settings'
                      : 'Details'
              }
              context={
                panel === 'rules'
                  ? 'These settings apply to the entire schema.'
                  : (active?.semanticPath ?? 'No selection')
              }
              contentKey={panel === 'rules' ? 'rules' : (active?.path ?? 'empty')}
              clearDisabled={busy || !!validationError}
              onClear={
                active || panel === 'rules'
                  ? () => {
                      setSelected(undefined);
                      setPanel('properties');
                    }
                  : undefined
              }
            >
              <div hidden={panel !== 'properties'}>
                {active ? (
                  <div key={active.path}>
                    {onShowRules && (
                      <button
                        className={styles.relatedRules}
                        type="button"
                        disabled={!!validationError}
                        onClick={() => onShowRules(active.semanticPath)}
                      >
                        View related rules
                      </button>
                    )}
                    <SchemaFieldProperties
                      kind={active.kind}
                      path={active.semanticPath}
                      value={active.definition}
                      onChange={(value) => update(active, active.name, value)}
                    />
                    {active.kind === 'slot' ? (
                      <div className="mt-3">
                        <SchemaFieldValueTest
                          key={active.path}
                          definition={active.definition}
                          required={active.required}
                          path={active.semanticPath}
                        />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    Select a node or field to edit its settings.
                  </p>
                )}
              </div>
              <div hidden={panel !== 'rules'}>
                {definition && !studioSection ? (
                  <SchemaDefinitionStructure
                    value={definition}
                    onChange={change}
                    onValidationChange={setRulesError}
                    showNodes={false}
                    embedded
                    progressive
                  />
                ) : null}
              </div>
            </SchemaDetailsPanel>
          )}
        </SchemaFieldValidation>
      </fieldset>
      {notice ? (
        <output className="sr-only" aria-live="polite">
          {notice}
        </output>
      ) : null}
      <Dialog open={intentOpen} onOpenChange={setIntentOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change description</DialogTitle>
            <DialogDescription>
              This description is saved with your edits when you save or continue to Review.
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-2 text-sm">
            Change description
            <textarea
              aria-label="Schema change intent"
              className="min-h-24 w-full rounded-md border bg-[var(--surface-card)] p-3"
              value={intent}
              onChange={(event) => setIntent(event.target.value)}
            />
          </label>
          <Button onClick={() => setIntentOpen(false)}>Done</Button>
        </DialogContent>
      </Dialog>
      {navigation.dialog}
      <Dialog
        open={!!conflict}
        onOpenChange={(open) => {
          if (!open) setConflict(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Name already exists</DialogTitle>
            <DialogDescription>
              Choose a new name to keep both definitions, or cancel this operation.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (conflict) transfer(conflict.row, conflict.target, conflict.item, conflictName);
            }}
          >
            <label className={overlay.field} htmlFor={`${overlayId}-name`}>
              New name
              <Input
                id={`${overlayId}-name`}
                aria-label="New name"
                value={conflictName}
                onChange={(event) => setConflictName(event.target.value)}
                aria-invalid={!!conflictError}
                autoFocus
              />
            </label>
            {conflictError ? (
              <p role="alert" className={styles.error}>
                {conflictError}
              </p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setConflict(undefined)}>
                Cancel
              </Button>
              <Button type="submit">Rename and continue</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
