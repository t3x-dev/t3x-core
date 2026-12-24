'use client';

import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react';
import { useState } from 'react';
import { JsonBlock } from '@/components/shared/JsonView';
import { Button } from '@/components/ui/button';
import { cn } from '@/utils/cn';
import type { StepRecord } from './TraceTimeline';

interface SpanCardProps {
  step: StepRecord;
  className?: string;
}

// Collapsible JSON viewer
function JsonViewer({
  data,
  label,
  defaultOpen = false,
}: {
  data: unknown;
  label: string;
  defaultOpen?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [copied, setCopied] = useState(false);

  const jsonString = JSON.stringify(data, null, 2) ?? 'Not recorded';
  const [copyError, setCopyError] = useState(false);
  const isLarge = jsonString.length > 500;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(jsonString);
    } catch {
      setCopyError(true);
      return;
    }
    setCopyError(false);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="rounded-lg border bg-muted/30">
      <div className="flex items-center pr-3">
        <button
          aria-expanded={isOpen}
          type="button"
          className="flex w-full items-center justify-between p-3 text-left hover:bg-muted/50"
          onClick={() => setIsOpen(!isOpen)}
        >
          <div className="flex items-center gap-2">
            {isOpen ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            )}
            <span className="text-sm font-medium">{label}</span>
            {!isOpen && (
              <span className="text-xs text-muted-foreground">
                {isLarge
                  ? `${Math.round(jsonString.length / 1024)}KB`
                  : `${jsonString.length} chars`}
              </span>
            )}
          </div>
        </button>
        <Button
          variant="ghost"
          size="sm"
          aria-label={`Copy ${label}`}
          className="h-6 w-6 p-0"
          onClick={handleCopy}
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-[var(--status-success)]" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </Button>
      </div>
      {copyError ? <output>Could not copy. Select the text to copy it manually.</output> : null}
      {isOpen && (
        <div className="border-t p-3">
          <JsonBlock
            className="overflow-auto text-xs font-mono max-h-64"
            text={jsonString}
            copy={false}
          />
        </div>
      )}
    </div>
  );
}

// LLM details section
function LLMDetails({ llm }: { llm: NonNullable<StepRecord['llm']> }) {
  return (
    <div className="space-y-3">
      {/* Model Info */}
      <div className="flex flex-wrap gap-[var(--space-group)] text-sm">
        <div>
          <span className="text-muted-foreground">Model: </span>
          <span className="font-medium">{llm.model}</span>
        </div>
        {llm.provider && (
          <div>
            <span className="text-muted-foreground">Provider: </span>
            <span className="font-medium">{llm.provider}</span>
          </div>
        )}
        {llm.temperature !== undefined && (
          <div>
            <span className="text-muted-foreground">Temperature: </span>
            <span className="font-mono">{llm.temperature}</span>
          </div>
        )}
      </div>

      {/* Token Usage */}
      <div className="rounded-lg border p-3">
        <p className="mb-[var(--space-item)] text-sm font-medium">Token Usage</p>
        <div className="grid grid-cols-3 gap-[var(--space-group)] text-sm">
          <div className="text-center">
            <p className="text-muted-foreground">Prompt</p>
            <p className="font-mono font-medium">{llm.tokens.prompt.toLocaleString()}</p>
          </div>
          <div className="text-center">
            <p className="text-muted-foreground">Completion</p>
            <p className="font-mono font-medium">{llm.tokens.completion.toLocaleString()}</p>
          </div>
          <div className="text-center">
            <p className="text-muted-foreground">Total</p>
            <p className="font-mono font-medium">{llm.tokens.total.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* Messages */}
      {llm.messages && llm.messages.length > 0 && (
        <div className="space-y-[var(--space-item)]">
          <p className="text-sm font-medium">Messages</p>
          {llm.messages.map((msg) => (
            <div
              key={`${msg.role}-${msg.content}`}
              className={cn(
                'rounded-lg border p-3',
                msg.role === 'user' && 'bg-[var(--status-info)]/5 border-[var(--status-info)]/20',
                msg.role === 'assistant' &&
                  'bg-[var(--status-success)]/5 border-[var(--status-success)]/20',
                msg.role === 'system' &&
                  'bg-[var(--status-warning)]/5 border-[var(--status-warning)]/20'
              )}
            >
              <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                {msg.role}
              </div>
              <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Tool details section
function ToolDetails({ tool }: { tool: NonNullable<StepRecord['tool']> }) {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-[var(--space-group)] text-sm">
        <div>
          <span className="text-muted-foreground">Tool: </span>
          <span className="font-medium">{tool.tool_name}</span>
        </div>
        {tool.was_expected !== undefined && (
          <span
            className={cn(
              'text-xs px-2 py-0.5 rounded border',
              tool.was_expected
                ? 'bg-[var(--status-success)]/10 text-[var(--status-success)] border-[var(--status-success)]/30'
                : 'bg-[var(--status-warning)]/10 text-[var(--status-warning)] border-[var(--status-warning)]/30'
            )}
          >
            {tool.was_expected ? 'Expected' : 'Unexpected'}
          </span>
        )}
      </div>

      <JsonViewer data={tool.tool_input} label="Input" defaultOpen />
      <JsonViewer data={tool.tool_output} label="Output" />
    </div>
  );
}

// Retrieval details section
function RetrievalDetails({ retrieval }: { retrieval: NonNullable<StepRecord['retrieval']> }) {
  return (
    <div className="space-y-3">
      <div className="rounded-lg border p-3">
        <p className="mb-1 text-xs font-medium text-muted-foreground">Query</p>
        <p className="text-sm">{retrieval.query}</p>
      </div>

      {retrieval.top_k && (
        <div className="text-sm">
          <span className="text-muted-foreground">Top K: </span>
          <span className="font-mono">{retrieval.top_k}</span>
        </div>
      )}

      <div className="space-y-[var(--space-item)]">
        <p className="text-sm font-medium">Documents ({retrieval.documents.length})</p>
        {retrieval.documents.map((doc, i) => (
          <div key={`${doc.content}-${doc.score ?? 'na'}-${i}`} className="rounded-lg border p-3">
            <div className="flex items-center justify-between mb-[var(--space-item)]">
              <span className="text-xs text-muted-foreground">Document {i + 1}</span>
              {doc.score !== undefined && (
                <span className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded">
                  score: {doc.score.toFixed(3)}
                </span>
              )}
            </div>
            <p className="text-sm whitespace-pre-wrap line-clamp-4">{doc.content}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SpanCard({ step, className }: SpanCardProps) {
  return (
    <div
      className={cn(
        'rounded-lg border bg-background p-[var(--space-group)] space-y-[var(--space-group)]',
        className
      )}
    >
      {/* Error Message */}
      {step.error && (
        <div className="rounded-lg border border-[var(--status-error)]/30 bg-[var(--status-error)]/5 p-3">
          <p className="text-xs font-medium text-[var(--status-error)] mb-1">Error</p>
          <p className="text-sm text-[var(--status-error)]">{step.error}</p>
        </div>
      )}

      {/* LLM Details */}
      {step.llm && <LLMDetails llm={step.llm} />}

      {/* Tool Details */}
      {step.tool && <ToolDetails tool={step.tool} />}

      {/* Retrieval Details */}
      {step.retrieval && <RetrievalDetails retrieval={step.retrieval} />}

      {(step.input !== undefined || step.output !== undefined) && (
        <div className="space-y-3">
          {step.input !== undefined && <JsonViewer data={step.input} label="Input" defaultOpen />}
          {step.output !== undefined && (
            <JsonViewer data={step.output} label="Output" defaultOpen />
          )}
        </div>
      )}

      {/* Legacy tokens display */}
      {step.tokens && !step.llm && (
        <div className="flex gap-[var(--space-group)] text-sm">
          <div>
            <span className="text-muted-foreground">Tokens In: </span>
            <span className="font-mono">{step.tokens.in}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Tokens Out: </span>
            <span className="font-mono">{step.tokens.out}</span>
          </div>
        </div>
      )}

      {/* Step metadata */}
      <div className="flex flex-wrap gap-[var(--space-group)] text-xs text-muted-foreground border-t pt-3">
        <div>
          <span>Step ID: </span>
          <code className="font-mono bg-muted px-1 rounded">{step.step_id}</code>
        </div>
        <div>
          <span>Type: </span>
          <code className="font-mono bg-muted px-1 rounded">{step.type}</code>
        </div>
        <div>
          <span>Index: </span>
          <span className="font-mono">{step.step_index}</span>
        </div>
      </div>
    </div>
  );
}
