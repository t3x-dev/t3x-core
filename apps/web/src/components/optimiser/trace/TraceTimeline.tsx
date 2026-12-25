'use client';

import { TraceRows } from '@/components/checks/RunTrace';
import { orderedSteps } from '@/domain/project/runTrace';
import { SpanCard } from './SpanCard';

// Span kind type matching runner schema
export type SpanKind = 'chain' | 'llm' | 'tool' | 'retriever' | 'workflow';

// Step record type matching runner schema
export interface StepRecord {
  step_id: string;
  step_index: number;
  name: string;
  type: string;
  parent_step_id?: string;
  span_kind?: SpanKind;
  input?: unknown;
  output?: unknown;
  latency_ms: number;
  tokens?: {
    in: number;
    out: number;
  };
  llm?: {
    model: string;
    provider?: string;
    messages?: Array<{ role: string; content: string }>;
    tokens: { prompt: number; completion: number; total: number };
    temperature?: number;
    max_tokens?: number;
  };
  tool?: {
    tool_name: string;
    tool_input: unknown;
    tool_output: unknown;
    was_expected?: boolean;
  };
  retrieval?: {
    query: string;
    documents: Array<{ content: string; score?: number; metadata?: Record<string, unknown> }>;
    top_k?: number;
  };
  status: 'ok' | 'error';
  error?: string;
}

interface TraceTimelineProps {
  steps: StepRecord[];
  className?: string;
}

export function TraceTimeline({ steps, className }: TraceTimelineProps) {
  const trace = orderedSteps(steps);
  return (
    <div className={className}>
      <TraceRows trace={trace} details={(step) => <SpanCard step={step} />} />
    </div>
  );
}

export type { StepRecord as TraceStep };
