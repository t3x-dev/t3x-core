/**
 * Claude LLM Provider
 *
 * Implementation of LLMProvider using Anthropic's Claude API.
 */

import type { ZodType } from 'zod';
import {
  type ContentBlock,
  type LLMBasicGenerateOptions,
  type LLMGenerateOptions,
  type LLMGenerateResult,
  type LLMPrompt,
  type LLMProvider,
  LLMProviderError,
  type LLMResult,
  type LLMTextStreamEvent,
  type StructuredResult,
  type ToolCall,
  type ToolDefinition,
  type ToolUseResult,
} from '../../llm/types';
import { getProxyUrl } from '../proxy';
import { extractJsonBlock } from './jsonExtract';
import { tryParseWithRepair } from './jsonRepair';
import { readProviderSse, streamFailure } from './sse';
import { normalizeClaudeStructuredData, toClaudeStructuredSchema } from './structuredSchema';
import { withWebSources } from './web-sources';

/**
 * Fetch with proxy support - always uses undici ProxyAgent when proxy is configured.
 */
async function fetchWithProxy(url: string, options: RequestInit): Promise<Response> {
  const proxyUrl = getProxyUrl();
  if (proxyUrl) {
    try {
      const { ProxyAgent, fetch: undiciFetch } = await import('undici');
      const response = await undiciFetch(url, {
        ...options,
        dispatcher: new ProxyAgent(proxyUrl),
      } as Parameters<typeof undiciFetch>[1]);
      return response as unknown as Response;
    } catch {
      return fetch(url, options);
    }
  }
  return fetch(url, options);
}

/**
 * Claude provider configuration
 */
export interface ClaudeProviderConfig {
  /** Anthropic API key */
  apiKey: string;
  /** Model to use (default: claude-sonnet-4-6) */
  model?: string;
  /** Base URL (default: https://api.anthropic.com) */
  baseUrl?: string;
}

/** Searches are billed one by one. A chat answer rarely needs more. */
const MAX_WEB_SEARCHES = 5;

interface ClaudeCitation {
  url?: string;
  title?: string;
  [key: string]: unknown;
}

interface ClaudeMessage {
  content: Array<{
    type: string;
    id?: string;
    name?: string;
    input?: unknown;
    text?: string;
    thinking?: string;
    signature?: string;
    tool_use_id?: string;
    citations?: ClaudeCitation[] | null;
  }>;
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

/**
 * Claude LLM Provider
 */
export class ClaudeProvider implements LLMProvider {
  readonly id = 'claude';

  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(config: ClaudeProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'claude-sonnet-4-6';
    this.baseUrl = config.baseUrl ?? 'https://api.anthropic.com';
  }

  async generate(prompt: string, options?: LLMBasicGenerateOptions): Promise<LLMGenerateResult> {
    const temperature = options?.temperature ?? 0.3;
    const maxTokens = options?.maxTokens ?? 2048;

    const url = `${this.baseUrl}/v1/messages`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: this.model,
          max_tokens: maxTokens,
          temperature,
          messages: [
            {
              role: 'user',
              content: prompt,
            },
          ],
          ...(options?.stopSequences && { stop_sequences: options.stopSequences }),
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        content: Array<{ type: string; text: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };

      // Extract text from response
      const textContent = data.content.find((c) => c.type === 'text');
      if (!textContent) {
        throw new LLMProviderError(this.id, undefined, 'No text content in response');
      }

      return {
        text: textContent.text,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      };
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof LLMProviderError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LLMProviderError(this.id, undefined, 'Request timeout after 120000ms');
      }
      throw new LLMProviderError(
        this.id,
        undefined,
        `Request failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  async generateFromPrompt(prompt: LLMPrompt, options: LLMGenerateOptions): Promise<LLMResult> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;

    const url = `${this.baseUrl}/v1/messages`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens:
            options.reasoningEffort && options.reasoningEffort !== 'low'
              ? Math.max(maxTokens, 8192)
              : maxTokens,
          ...(options.reasoningEffort && options.reasoningEffort !== 'low'
            ? {
                thinking: {
                  type: 'enabled',
                  budget_tokens: options.reasoningEffort === 'high' ? 4096 : 2048,
                },
              }
            : { temperature }),
          ...(prompt.system && { system: prompt.system }),
          messages: prompt.messages,
          ...(options.stopSequences && { stop_sequences: options.stopSequences }),
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        content: Array<{ type: string; text: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };

      const textContent = data.content.find((c) => c.type === 'text');
      if (!textContent) {
        throw new LLMProviderError(this.id, undefined, 'No text content in response');
      }

      return {
        text: textContent.text,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
      };
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof LLMProviderError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LLMProviderError(this.id, undefined, 'Request timeout after 120000ms');
      }
      throw new LLMProviderError(
        this.id,
        undefined,
        `Request failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  async *streamFromPrompt(
    prompt: LLMPrompt,
    options: LLMGenerateOptions,
    signal?: AbortSignal
  ): AsyncGenerator<LLMTextStreamEvent> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;
    const url = `${this.baseUrl}/v1/messages`;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timeoutId = setTimeout(() => controller.abort(), 120_000);
    const usage = { inputTokens: 0, outputTokens: 0 };
    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens:
            options.reasoningEffort && options.reasoningEffort !== 'low'
              ? Math.max(maxTokens, 8192)
              : maxTokens,
          ...(options.reasoningEffort && options.reasoningEffort !== 'low'
            ? {
                thinking: {
                  type: 'enabled',
                  budget_tokens: options.reasoningEffort === 'high' ? 4096 : 2048,
                },
              }
            : { temperature }),
          stream: true,
          ...(prompt.system && { system: prompt.system }),
          messages: prompt.messages,
          ...(options.stopSequences && { stop_sequences: options.stopSequences }),
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${await response.text()}`
        );
      }
      for await (const frame of readProviderSse(response)) {
        let data: {
          message?: { usage?: { input_tokens?: number } };
          delta?: { type?: string; text?: string; stop_reason?: string };
          usage?: { output_tokens?: number };
        };
        try {
          data = JSON.parse(frame.data) as typeof data;
        } catch {
          continue;
        }
        if (frame.event === 'message_start' && data.message?.usage) {
          usage.inputTokens = data.message.usage.input_tokens ?? usage.inputTokens;
        }
        if (frame.event === 'content_block_delta' && data.delta?.type === 'text_delta') {
          if (data.delta.text) yield { type: 'text', text: data.delta.text };
        }
        if (frame.event === 'message_delta' && data.usage) {
          usage.outputTokens = data.usage.output_tokens ?? usage.outputTokens;
        }
      }
      yield { type: 'done', usage };
    } catch (error) {
      if (error instanceof LLMProviderError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LLMProviderError(
          this.id,
          undefined,
          signal?.aborted ? 'Request cancelled' : 'Request timeout after 120000ms'
        );
      }
      throw new LLMProviderError(
        this.id,
        undefined,
        `Request failed: ${error instanceof Error ? error.message : String(error)}`
      );
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abort);
    }
  }

  async generateStructured<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    try {
      return await this.generateStructuredViaOutputConfig(prompt, schema, options);
    } catch (error) {
      // Deterministic fallback: the Anthropic structured-output path
      // intermittently returns a response with no tool_use block and no JSON
      // text block (observed on opus reproducibly). Rather than failing, retry
      // via the plain messages API and extract JSON from the text response.
      // No prompt change — the prompt already instructs the model to return
      // JSON only.
      if (
        error instanceof LLMProviderError &&
        (error.message.endsWith('No structured data found in response') ||
          (error.statusCode === 400 &&
            error.message.includes(
              'Empty schema ({}) that accepts any JSON value is not supported'
            )))
      ) {
        return this.generateStructuredViaText(prompt, schema, options);
      }
      throw error;
    }
  }

  private async generateStructuredViaOutputConfig<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;
    const jsonSchema = toClaudeStructuredSchema(schema);

    const url = `${this.baseUrl}/v1/messages`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens: maxTokens,
          temperature,
          ...(prompt.system && { system: prompt.system }),
          messages: prompt.messages,
          output_config: {
            format: {
              type: 'json_schema',
              schema: jsonSchema,
            },
          },
          ...(options.stopSequences && { stop_sequences: options.stopSequences }),
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        content: Array<{ type: string; text?: string; name?: string; input?: unknown }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };

      const usage = {
        inputTokens: data.usage?.input_tokens ?? 0,
        outputTokens: data.usage?.output_tokens ?? 0,
      };

      // Backward-compatible fallback if the API still returns tool_use blocks.
      const toolUseBlock = data.content.find(
        (c) => c.type === 'tool_use' && c.name === 'extract_data'
      );
      if (toolUseBlock?.input !== undefined) {
        const parsed = schema.parse(normalizeClaudeStructuredData(toolUseBlock.input));
        return { data: parsed, usage };
      }

      // Fallback: try text block with JSON (with F12 repair).
      const textBlock = data.content.find((c) => c.type === 'text' && c.text);
      if (textBlock?.text) {
        const repaired = tryParseWithRepair(textBlock.text);
        if (repaired.ok) {
          try {
            const parsed = schema.parse(normalizeClaudeStructuredData(repaired.value));
            return { data: parsed, usage };
          } catch {
            // fall through to error
          }
        }
      }

      throw new LLMProviderError(this.id, undefined, 'No structured data found in response');
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof LLMProviderError) {
        throw error;
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LLMProviderError(this.id, undefined, 'Request timeout after 120000ms');
      }
      throw new LLMProviderError(
        this.id,
        undefined,
        `Request failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  private async generateStructuredViaText<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    const jsonSchema = toClaudeStructuredSchema(schema);
    const fallbackPrompt: LLMPrompt = {
      ...prompt,
      system: [
        prompt.system,
        'Return JSON only. The response must match this JSON Schema exactly:',
        JSON.stringify(jsonSchema),
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
    const result = await this.generateFromPrompt(fallbackPrompt, options);
    const jsonText = extractJsonBlock(result.text);
    if (!jsonText) {
      // F6: carry the raw response through so pipeline logs can diagnose
      // why Claude produced no JSON, instead of silently dropping it.
      throw new LLMProviderError(
        this.id,
        undefined,
        'No structured data found in response',
        undefined,
        { rawText: result.text }
      );
    }
    // F12: try JSON.parse, and on failure apply deterministic repairs
    // (strip comments, close brackets, strip trailing commas). Covers the
    // common "near-valid JSON" cases without an extra LLM round-trip.
    const repaired = tryParseWithRepair(jsonText);
    if (!repaired.ok) {
      throw new LLMProviderError(
        this.id,
        undefined,
        'Failed to parse response as JSON',
        undefined,
        { rawText: result.text, jsonText }
      );
    }
    const jsonData = repaired.value;
    try {
      const parsed = schema.parse(normalizeClaudeStructuredData(jsonData));
      return { data: parsed, usage: result.usage };
    } catch (schemaError) {
      const issues =
        schemaError && typeof schemaError === 'object' && 'issues' in schemaError
          ? (schemaError as { issues: unknown }).issues
          : undefined;
      throw new LLMProviderError(
        this.id,
        undefined,
        'Response JSON does not match expected schema',
        undefined,
        { rawText: result.text, jsonText, issues }
      );
    }
  }

  async generateWithTools(
    prompt: LLMPrompt,
    tools: ToolDefinition[],
    options: LLMGenerateOptions
  ): Promise<ToolUseResult> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 8192;

    const url = `${this.baseUrl}/v1/messages`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 120_000);

    const request = (messages: LLMPrompt['messages'], webSearch: boolean) =>
      fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': this.apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: options.model,
          max_tokens:
            options.reasoningEffort && options.reasoningEffort !== 'low'
              ? Math.max(maxTokens, 8192)
              : maxTokens,
          ...(options.reasoningEffort && options.reasoningEffort !== 'low'
            ? {
                thinking: {
                  type: 'enabled',
                  budget_tokens: options.reasoningEffort === 'high' ? 4096 : 2048,
                },
              }
            : { temperature }),
          // A tool loop sends the same instructions, tools and history at every
          // step. The first marker is shared by all chats, the second grows with one.
          ...(prompt.system && {
            system: [{ type: 'text', text: prompt.system, cache_control: { type: 'ephemeral' } }],
          }),
          cache_control: { type: 'ephemeral' },
          messages,
          tools: [
            ...tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.input_schema,
            })),
            ...(webSearch
              ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: MAX_WEB_SEARCHES }]
              : []),
          ],
          tool_choice: { type: 'auto' },
          ...(options.onText ? { stream: true } : {}),
          ...(options.stopSequences && { stop_sequences: options.stopSequences }),
        }),
        signal: controller.signal,
      });

    try {
      const content: ClaudeMessage['content'] = [];
      const usage = { inputTokens: 0, outputTokens: 0 };
      let webSearch = !!options.webSearch;
      let data: ClaudeMessage;
      let pauses = 0;
      do {
        const messages: LLMPrompt['messages'] = content.length
          ? [...prompt.messages, { role: 'assistant', content: content as ContentBlock[] }]
          : prompt.messages;
        let response = await request(messages, webSearch);
        // Some models and accounts cannot search. The answer still matters.
        if (response.status === 400 && webSearch && !content.length) {
          await response.body?.cancel();
          webSearch = false;
          response = await request(messages, false);
        }
        if (!response.ok) {
          throw new LLMProviderError(
            this.id,
            response.status,
            `API request failed: ${response.status} ${await response.text()}`
          );
        }
        data = options.onText
          ? await this.readMessageStream(response, options.onText, options.webSearch?.onSearch)
          : (JSON.parse(await response.text()) as ClaudeMessage);
        content.push(...data.content);
        // Claude reports cached input separately, so add it to keep the real size.
        usage.inputTokens +=
          (data.usage?.input_tokens ?? 0) +
          (data.usage?.cache_creation_input_tokens ?? 0) +
          (data.usage?.cache_read_input_tokens ?? 0);
        usage.outputTokens += data.usage?.output_tokens ?? 0;
        // A long search can pause. Sending the message back unchanged continues it.
      } while (data.stop_reason === 'pause_turn' && pauses++ < 3);
      if (data.stop_reason === 'pause_turn')
        throw new LLMProviderError(this.id, undefined, 'Web search did not finish');
      clearTimeout(timeoutId);

      const toolCalls: ToolCall[] = content
        .filter(
          (c): c is typeof c & { id: string; name: string } =>
            c.type === 'tool_use' && typeof c.name === 'string' && typeof c.id === 'string'
        )
        .map((c) => ({ id: c.id, name: c.name, input: c.input }));

      const stopReason =
        data.stop_reason === 'tool_use'
          ? ('tool_use' as const)
          : data.stop_reason === 'max_tokens'
            ? ('max_tokens' as const)
            : ('end_turn' as const);

      const searched = content.some((block) => block.type === 'server_tool_use');
      return {
        tool_calls: toolCalls,
        ...(searched
          ? {
              text: content
                .map((block) =>
                  block.type === 'text'
                    ? withWebSources(block.text ?? '', block.citations ?? undefined)
                    : ''
                )
                .join(''),
            }
          : {}),
        stop_reason: stopReason,
        usage,
        _rawAssistantContent: content as ContentBlock[],
      };
    } catch (error) {
      clearTimeout(timeoutId);
      if (error instanceof LLMProviderError) throw error;
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LLMProviderError(this.id, undefined, 'Request timeout after 120000ms');
      }
      throw new LLMProviderError(
        this.id,
        undefined,
        `Request failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  // Rebuild the message a non-streaming call returns, including signed thinking.
  private async readMessageStream(
    response: Response,
    onText: NonNullable<LLMGenerateOptions['onText']>,
    onSearch?: NonNullable<LLMGenerateOptions['webSearch']>['onSearch']
  ): Promise<ClaudeMessage> {
    const message: ClaudeMessage = { content: [], usage: {} };
    const toolInputs = new Map<number, string>();
    for await (const frame of readProviderSse(response)) {
      let event: {
        type?: string;
        index?: number;
        message?: { usage?: ClaudeMessage['usage'] };
        content_block?: ClaudeMessage['content'][number];
        delta?: {
          type?: string;
          text?: string;
          partial_json?: string;
          thinking?: string;
          signature?: string;
          stop_reason?: string;
          citation?: ClaudeCitation;
        };
        usage?: ClaudeMessage['usage'];
      };
      try {
        event = JSON.parse(frame.data) as typeof event;
      } catch {
        throw new LLMProviderError(this.id, undefined, 'Invalid stream data');
      }
      const { delta, index = 0 } = event;
      const block = message.content[index];
      switch (event.type) {
        case 'message_start':
          message.usage = { ...event.message?.usage };
          break;
        case 'content_block_start':
          if (event.content_block) message.content[index] = { ...event.content_block };
          if (event.content_block?.type === 'server_tool_use' && event.content_block.id)
            await onSearch?.({ id: event.content_block.id, status: 'started' });
          else if (
            event.content_block?.type === 'web_search_tool_result' &&
            event.content_block.tool_use_id
          )
            await onSearch?.({ id: event.content_block.tool_use_id, status: 'completed' });
          break;
        case 'content_block_delta':
          if (!block || !delta) break;
          if (delta.type === 'text_delta' && delta.text) {
            block.text = (block.text ?? '') + delta.text;
            await onText(delta.text);
          } else if (delta.type === 'input_json_delta')
            toolInputs.set(index, (toolInputs.get(index) ?? '') + (delta.partial_json ?? ''));
          else if (delta.type === 'thinking_delta')
            block.thinking = (block.thinking ?? '') + (delta.thinking ?? '');
          else if (delta.type === 'citations_delta' && delta.citation)
            block.citations = [...(block.citations ?? []), delta.citation];
          else if (delta.type === 'signature_delta') block.signature = delta.signature;
          break;
        case 'content_block_stop': {
          const input = toolInputs.get(index);
          if (block && input) block.input = JSON.parse(input);
          break;
        }
        case 'message_delta':
          if (delta?.stop_reason) message.stop_reason = delta.stop_reason;
          message.usage = { ...message.usage, ...event.usage };
          break;
        case 'message_stop':
          return message;
        case 'error':
          throw streamFailure(this.id, frame.data);
      }
    }
    throw new LLMProviderError(this.id, undefined, 'Stream ended before completion');
  }

  async resolveConflict(
    baseText: string | null,
    sourceText: string | null,
    targetText: string | null,
    context?: string
  ): Promise<LLMGenerateResult> {
    const prompt = `You are a merge conflict resolver. Given three versions of text (base, source, and target), produce a merged result that preserves the intent of both changes.

## Base Version (Common Ancestor)
${baseText ?? '(deleted)'}

## Source Version (Branch A)
${sourceText ?? '(deleted)'}

## Target Version (Branch B)
${targetText ?? '(deleted)'}

${context ? `## Additional Context\n${context}\n` : ''}

## Instructions
1. Analyze what changed in each branch relative to base
2. Combine both changes if they don't conflict semantically
3. If they conflict semantically, prefer the more specific/detailed version
4. Output ONLY the resolved text, no explanations

## Resolved Text`;

    return this.generate(prompt, { temperature: 0.2, maxTokens: 1024 });
  }
}

/**
 * Create a Claude provider
 */
export function createClaudeProvider(config: ClaudeProviderConfig): ClaudeProvider {
  return new ClaudeProvider(config);
}
