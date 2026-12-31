'use client';

import {
  ArrowLeft,
  BookOpen,
  CheckCircle,
  CircleAlert,
  Clock,
  Download,
  GitCompare,
  Loader2,
  RotateCw,
} from 'lucide-react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo } from 'react';
import {
  AdditionalMetrics,
  EvaluationCase,
  EvaluationSummary,
} from '@/components/checks/EvaluationCase';
import styles from '@/components/checks/EvaluationCase.module.css';
import { ErrorBoundary } from '@/components/layout/ErrorBoundary';
import {
  AssertionsSection,
  type Suggestion,
  type Violation,
} from '@/components/optimiser/AssertionsSection';
import { ChartToggle } from '@/components/optimiser/charts/ChartToggle';
import { ReportHeader } from '@/components/optimiser/ReportHeader';
import { type StepRecord, TraceTimeline } from '@/components/optimiser/trace';
import { Breadcrumb } from '@/components/shared/Breadcrumb';
import { ShareLinkButton } from '@/components/shared/ShareLinkButton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { evaluationCompareHref } from '@/domain/evaluationLocation';
import {
  type EngineRun,
  evaluationFor,
  evaluationListHref,
  evaluationPage,
} from '@/domain/project/evaluation';
import { pairHref, pairSelection } from '@/domain/project/evaluationComparison';
import { getProjectIdRepoPath, getProjectRepoPath } from '@/domain/project/repoPath';
import { useEvaluation } from '@/hooks/projects/useEvaluations';
import { useProjectCrud } from '@/hooks/projects/useProjectCrud';
import { useKeyboardNavigation } from '@/hooks/shared/useKeyboardNavigation';
import { useViewPreference } from '@/hooks/shared/useViewPreference';
import { updateEngineRun } from '@/infrastructure';
import { exportRunAsJSON, exportRunAsMarkdown } from '@/infrastructure/export/report';
import { useProjectStore } from '@/store/projectStore';
import { cn } from '@/utils/cn';

// Types for parsed result data
interface DimensionScores {
  task_completion: number;
  tool_use: number;
  trajectory_efficiency: number;
  cost_efficiency: number;
  latency: number;
}

interface TraceSummary {
  trajectory: {
    total_steps: number;
    llm_calls: number;
    tool_calls: number;
    retrieval_calls: number;
    failed_steps: number;
  };
  tokens: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  latency_ms: number;
}

interface EvalResult {
  passed: boolean;
  score: number;
  dimension_scores?: DimensionScores;
  violations?: Violation[];
  suggestion?: Suggestion;
}

// LLM-generated assertions (from result.assertions)
// Supports both old format (type/message/patch_suggestion) and new format (passed/details/lesson)
interface LLMAssertion {
  id: string;
  type: 'pass' | 'fail' | 'warning';
  category: string;
  message: string;
  confidence?: number;
  patch_suggestion?: string;
  // New format fields (aligned with Leaf Assertion)
  constraint_id?: string;
  passed?: boolean;
  details?: string;
  lesson?: string;
}

interface ParsedRunData {
  evalResult: EvalResult | null;
  traceSummary: TraceSummary | null;
  steps: StepRecord[];
  llmAssertions: LLMAssertion[]; // Array of LLM-generated assertions
}

/**
 * Parse run result data
 */
function parseRunData(run: EngineRun): ParsedRunData {
  const result = run.result as Record<string, unknown> | null;
  if (!result) {
    return { evalResult: null, traceSummary: null, steps: [], llmAssertions: [] };
  }

  // Parse eval result
  const runReport = result.run_report as Record<string, unknown> | undefined;
  const evalResultRaw = (runReport?.eval_result || result.eval_result) as
    | Record<string, unknown>
    | undefined;

  // Parse suggestion - can be string or object with content/confidence
  let suggestion: Suggestion | undefined;
  const suggestionRaw = evalResultRaw?.suggestion;
  if (typeof suggestionRaw === 'string') {
    suggestion = { content: suggestionRaw };
  } else if (suggestionRaw && typeof suggestionRaw === 'object') {
    const suggestionObj = suggestionRaw as Record<string, unknown>;
    suggestion = {
      content: suggestionObj.content as string,
      confidence: suggestionObj.confidence as number | undefined,
    };
  }

  const evalResult: EvalResult | null = evalResultRaw
    ? {
        passed: evalResultRaw.passed as boolean,
        score: evalResultRaw.score as number,
        dimension_scores: evalResultRaw.dimension_scores as DimensionScores | undefined,
        violations: evalResultRaw.violations as Violation[] | undefined,
        suggestion,
      }
    : null;

  // Parse trace summary
  const traceSummaryRaw = result.trace_summary as Record<string, unknown> | undefined;
  const traceSummary: TraceSummary | null =
    traceSummaryRaw?.trajectory && traceSummaryRaw.tokens
      ? {
          trajectory: traceSummaryRaw.trajectory as TraceSummary['trajectory'],
          tokens: traceSummaryRaw.tokens as TraceSummary['tokens'],
          latency_ms: traceSummaryRaw.latency_ms as number,
        }
      : null;

  // Parse steps from run_report.trace or full_trace (fallback)
  // Runner returns: run_report.trace.steps (not run_record.steps)
  const traceRaw = runReport?.trace as Record<string, unknown> | undefined; // trace: execution trace object
  const fullTraceRaw = result.full_trace as Record<string, unknown> | undefined; // full_trace: complete trace (conditional storage)
  const stepsRaw = (traceRaw?.steps || fullTraceRaw?.steps || result.steps) as
    | StepRecord[]
    | undefined;
  const steps = Array.isArray(stepsRaw)
    ? stepsRaw.filter((step) => step && typeof step === 'object')
    : [];

  // Parse LLM assertions (from result.assertions)
  // Normalize: support both old format (type/message) and new format (passed/details)
  const assertionsRaw = Array.isArray(result.assertions)
    ? (result.assertions.filter((a) => a && typeof a === 'object') as Record<string, unknown>[])
    : [];
  const llmAssertions: LLMAssertion[] = assertionsRaw.map((a, idx) => ({
    id: (typeof a.id === 'string' && a.id) || `assert_${String(idx).padStart(3, '0')}`,
    type:
      typeof a.passed === 'boolean'
        ? a.passed
          ? 'pass'
          : 'fail'
        : (((a.type as string) || 'fail') as 'pass' | 'fail' | 'warning'),
    category: (a.category as string) || 'behavior',
    message: (a.details as string) || (a.message as string) || '',
    confidence: typeof a.confidence === 'number' ? a.confidence : undefined,
    patch_suggestion: (a.lesson as string) || (a.patch_suggestion as string) || undefined,
    constraint_id: a.constraint_id as string | undefined,
    passed: typeof a.passed === 'boolean' ? a.passed : undefined,
    details: (a.details as string) || (a.message as string) || undefined,
    lesson: (a.lesson as string) || (a.patch_suggestion as string) || undefined,
  }));

  return { evalResult, traceSummary, steps, llmAssertions };
}

/**
 * Format token count
 */
function formatTokens(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens < 0) return 'Not recorded';
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}k`;
  return tokens.toString();
}

export default function RunDetailPage() {
  const params = useParams();
  const runId = params.runId as string;
  const router = useRouter();

  const search = useSearchParams();
  const project = search.get('project');
  const { data: run, isLoading: loading, error, refetch } = useEvaluation(runId, project);
  const requestedTab = search.get('panel');
  const panels = ['overview', 'trace', 'assertions', 'metrics'] as const;
  const panel = useViewPreference({
    key: 't3x.evaluation.panel',
    scope: project ? { projectId: project } : 'user',
    options: panels,
    defaultValue: 'overview',
  });
  const activeTab =
    panels.find((item) => item === requestedTab) ?? (search.has('rule') ? 'overview' : panel.value);
  function locate(key: string, value: string | null) {
    const params = new URLSearchParams(search.toString());
    if (value) params.set(key, value);
    else params.delete(key);
    window.history.replaceState(
      null,
      '',
      window.location.pathname + (params.size ? '?' + params : '')
    );
  }
  const getProject = useProjectStore((s) => s.getProject);
  const projectsInitialized = useProjectStore((s) => s.initialized);
  const { list: fetchProjects } = useProjectCrud();

  // Ensure project store is initialized (for breadcrumb project name)
  useEffect(() => {
    if (!projectsInitialized) fetchProjects();
  }, [projectsInitialized, fetchProjects]);

  const handleUpdateRun = useCallback(
    async (patch: { title?: string; description?: string; tags?: string[] }) => {
      if (!run) return;
      await updateEngineRun(runId, patch);
      refetch();
    },
    [run, runId, refetch]
  );

  // Keyboard navigation for assertions
  const assertionIds = useMemo(
    () => (run ? parseRunData(run).llmAssertions.map((a) => a.id) : []),
    [run?.run_id]
  );

  const { activeId: activeAssertionId } = useKeyboardNavigation({
    ids: assertionIds,
    onSelect: (id) => {
      if (id) {
        const el = document.querySelector(`[data-assertion-id="${CSS.escape(id)}"]`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    enabled: !loading && activeTab === 'assertions',
  });

  if (loading) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        <span className="text-sm text-muted-foreground">Loading run...</span>
      </div>
    );
  }

  if (error || !run) {
    return (
      <div className="flex h-full flex-col gap-[var(--space-section)] p-[var(--space-page)]">
        <Card className="mx-auto max-w-md">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <CircleAlert className="mb-[var(--space-group)] h-12 w-12 text-[var(--status-error)]" />
            <h2 className="text-lg font-semibold">Report unavailable</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Could not read this report for the requested run and repository.
            </p>
            <Button variant="outline" className="mt-4" onClick={refetch}>
              Try again
            </Button>
            <Button
              variant="outline"
              className="mt-6"
              onClick={() => router.push(evaluationCompareHref())}
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { evalResult, traceSummary, steps, llmAssertions } = parseRunData(run);
  const report = evaluationFor(run);
  const repo = run.project_id ? getProject(run.project_id) : undefined;
  const a = search.get('runA');
  const b = search.get('runB');
  const page = evaluationPage(search.get('page'));
  const pair =
    run.project_id && a && b && a !== b && (a === runId || b === runId)
      ? pairHref(run.project_id, a, b, page)
      : null;
  const back =
    run.project_id && search.get('from') === 'run'
      ? evaluationListHref(
          repo ? getProjectRepoPath(repo) : getProjectIdRepoPath(run.project_id),
          evaluationPage(search.get('page'))
        )
      : null;
  const dimensionScores = evalResult?.dimension_scores;
  const violations = evalResult?.violations || [];
  const suggestion = evalResult?.suggestion;

  return (
    <ErrorBoundary>
      <div className="flex h-full flex-col">
        {/* Fixed Header */}
        <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--stroke-divider)] bg-[var(--surface-panel)] px-[var(--page-reading-inset)] py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(pair ?? back ?? evaluationCompareHref())}
            >
              <ArrowLeft className="h-4 w-4" />
              {pair ? 'Back to comparison' : back ? 'Back to evaluations' : 'Back to dashboard'}
            </Button>
            <Breadcrumb
              segments={[
                { label: 'Home', href: '/' },
                ...(run.project_id
                  ? [
                      {
                        label: getProject(run.project_id)?.name || 'Project',
                        href: `/project/${run.project_id}`,
                      },
                    ]
                  : []),
                ...(run.leaf?.id?.startsWith('leaf_') && run.project_id
                  ? [
                      {
                        label: run.leaf.title || run.leaf.id,
                      },
                    ]
                  : []),
                { label: run.title || `Run ${runId.slice(0, 8)}` },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Download className="h-4 w-4" />
                  Export
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => exportRunAsMarkdown(run)}>
                  Export as Markdown
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportRunAsJSON(run)}>
                  Export as JSON
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ShareLinkButton entityType="run" entityId={runId} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <GitCompare className="h-4 w-4" />
                  Compare
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {run.project_id ? (
                  <DropdownMenuItem
                    onClick={() =>
                      router.push(
                        pairSelection(
                          repo
                            ? getProjectRepoPath(repo)
                            : getProjectIdRepoPath(run.project_id ?? ''),
                          page,
                          [run.run_id]
                        )
                      )
                    }
                  >
                    Compare this run
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onClick={() => {
                    const model = run.metadata?.model;
                    const version = run.metadata?.prompt_version;
                    const eligible =
                      (run.status === 'completed' || run.status === 'failed') && model && version;
                    router.push(
                      evaluationCompareHref(
                        run.project_id,
                        eligible ? { a: `${model}|${version}` } : {}
                      )
                    );
                  }}
                >
                  Compare configurations
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button variant="outline" size="sm" aria-label="Refresh report" onClick={refetch}>
              <RotateCw className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Scrollable Content */}
        <div data-page-scroll className="flex-1">
          <div
            data-page-frame
            className="flex flex-col gap-[var(--page-section-gap)] py-[var(--page-top-space)]"
          >
            <ReportHeader
              key={runId}
              runId={runId}
              title={run.title}
              description={run.description}
              tags={run.tags}
              status={run.status}
              context={[report.caseName, run.metadata?.model, run.metadata?.prompt_version]
                .filter(Boolean)
                .join(' · ')}
              createdAt={run.created_at}
              onUpdate={handleUpdateRun}
            />

            <EvaluationSummary report={report} />
            <Tabs
              value={activeTab}
              onValueChange={(value) => {
                panel.select(value as typeof panel.value);
                locate('panel', value);
              }}
              className="flex-1"
            >
              <TabsList className={styles.tabs} aria-label="Evaluation details">
                <TabsTrigger value="overview">Case details</TabsTrigger>
                <TabsTrigger value="metrics">Metrics</TabsTrigger>
                <TabsTrigger value="trace">Trace</TabsTrigger>
                <TabsTrigger value="assertions">Model feedback</TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="mt-3">
                <EvaluationCase
                  report={report}
                  selected={search.get('rule')}
                  select={(p) => locate('rule', String(p))}
                />
              </TabsContent>
              <TabsContent value="metrics" className="mt-3 space-y-4">
                <AdditionalMetrics report={report} />
                {report.stepTime ? (
                  <p className="text-sm text-muted-foreground">
                    Sum of step durations · {report.stepTime}. Parent and child steps can overlap.
                  </p>
                ) : null}
                <div className="grid gap-[var(--space-section)] lg:grid-cols-2">
                  {/* Dimension Scores */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Dimension Scores</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {dimensionScores ? (
                        <ChartToggle scores={dimensionScores} />
                      ) : (
                        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
                          No dimension scores available
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Trajectory Summary */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Recorded trajectory summary</CardTitle>
                    </CardHeader>
                    <CardContent>
                      {traceSummary ? (
                        <div className="space-y-[var(--space-group)]">
                          {/* Steps */}
                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded-lg border bg-muted/30 p-3 text-center">
                              <p className="text-2xl font-bold">
                                {traceSummary.trajectory.total_steps}
                              </p>
                              <p className="text-xs text-muted-foreground">Total Steps</p>
                            </div>
                            <div className="rounded-lg border bg-muted/30 p-3 text-center">
                              <p className="text-2xl font-bold">
                                {traceSummary.trajectory.llm_calls}
                              </p>
                              <p className="text-xs text-muted-foreground">LLM Calls</p>
                            </div>
                            <div className="rounded-lg border bg-muted/30 p-3 text-center">
                              <p className="text-2xl font-bold">
                                {traceSummary.trajectory.tool_calls}
                              </p>
                              <p className="text-xs text-muted-foreground">Tool Calls</p>
                            </div>
                            <div className="rounded-lg border bg-muted/30 p-3 text-center">
                              <p className="text-2xl font-bold text-[var(--status-error)]">
                                {traceSummary.trajectory.failed_steps}
                              </p>
                              <p className="text-xs text-muted-foreground">Failed Steps</p>
                            </div>
                          </div>

                          {/* Token breakdown */}
                          <div className="rounded-lg border p-3">
                            <p className="mb-[var(--space-item)] text-sm font-medium">
                              Token Usage
                            </p>
                            <div className="space-y-1 text-sm">
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Prompt</span>
                                <span className="font-mono">
                                  {formatTokens(traceSummary.tokens.prompt_tokens)}
                                </span>
                              </div>
                              <div className="flex justify-between">
                                <span className="text-muted-foreground">Completion</span>
                                <span className="font-mono">
                                  {formatTokens(traceSummary.tokens.completion_tokens)}
                                </span>
                              </div>
                              <div className="flex justify-between border-t pt-1">
                                <span className="font-medium">Total</span>
                                <span className="font-mono font-medium">
                                  {formatTokens(traceSummary.tokens.total_tokens)}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="flex h-48 items-center justify-center text-sm text-muted-foreground">
                          No trajectory data available
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Violations & Suggestions */}
                <AssertionsSection violations={violations} suggestion={suggestion} />
              </TabsContent>

              {/* Trace Tab */}
              <TabsContent value="trace" className="mt-4">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Execution Trace</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <TraceTimeline steps={steps} />
                  </CardContent>
                </Card>
              </TabsContent>

              {/* Assertions Tab — unified: data from result_json, with Pin + Re-tune actions */}
              <TabsContent value="assertions" className="mt-4 space-y-6">
                {llmAssertions.length > 0 ? (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="flex items-center gap-2 text-base">
                        Model feedback
                        <Badge variant="outline" className="text-xs font-normal">
                          {llmAssertions.filter((a) => a.passed || a.type === 'pass').length}/
                          {llmAssertions.length} passed
                        </Badge>
                      </CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Generated feedback is separate from the recorded rule checks in Case
                        details.
                      </p>
                    </CardHeader>
                    <CardContent>
                      <div className="space-y-3">
                        {llmAssertions.map((assertion) => {
                          const isFailed = assertion.type === 'fail';
                          const isWarning = assertion.type === 'warning';
                          const isPassed = !isFailed && !isWarning;
                          return (
                            <div
                              key={assertion.id}
                              data-assertion-id={assertion.id}
                              className={cn(
                                'rounded-lg border p-3 transition-shadow',
                                isFailed
                                  ? 'border-[var(--status-error)]/30 bg-[var(--status-error-muted)]'
                                  : isWarning
                                    ? 'border-[var(--status-warning)]/30 bg-[var(--status-warning-muted)]'
                                    : 'border-[var(--status-success)]/30 bg-[var(--status-success-muted)]',
                                activeAssertionId === assertion.id && 'ring-2 ring-ring'
                              )}
                            >
                              <div className="flex items-start gap-3">
                                {isFailed ? (
                                  <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-error)]" />
                                ) : isWarning ? (
                                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" />
                                ) : (
                                  <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-success)]" />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <Badge variant="outline" className="text-xs">
                                      {assertion.category}
                                    </Badge>
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'text-xs',
                                        isFailed
                                          ? 'border-[var(--status-error)]/30 text-[var(--status-error)]'
                                          : isWarning
                                            ? 'border-[var(--status-warning)]/30 text-[var(--status-warning)]'
                                            : 'border-[var(--status-success)]/30 text-[var(--status-success)]'
                                      )}
                                    >
                                      {isPassed ? 'passed' : isFailed ? 'failed' : 'warning'}
                                    </Badge>
                                    {assertion.confidence !== undefined ? (
                                      <span className="text-xs text-muted-foreground">
                                        {Math.round(assertion.confidence * 100)}% confidence
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-1 text-sm">{assertion.message}</p>
                                  {assertion.patch_suggestion && (
                                    <div className="mt-2 flex items-start gap-1.5 rounded bg-[var(--status-warning-muted)] p-2 text-xs">
                                      <BookOpen className="mt-0.5 h-3 w-3 shrink-0 text-[var(--status-warning)]" />
                                      <div>
                                        <span className="font-medium text-[var(--status-warning)]">
                                          Lesson:{' '}
                                        </span>
                                        <span className="text-[var(--status-warning)]">
                                          {assertion.patch_suggestion}
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card>
                    <CardContent className="flex h-32 items-center justify-center text-sm text-muted-foreground">
                      No model feedback recorded
                    </CardContent>
                  </Card>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </ErrorBoundary>
  );
}
