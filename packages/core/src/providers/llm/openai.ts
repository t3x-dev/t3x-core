/**
 * OpenAI LLM Provider
 *
 * Implementation of LLMProvider using OpenAI's Chat Completions API.
 * Tool calling uses the Responses API, which allows function tools together
 * with reasoning effort.
 */

import type { ZodType } from 'zod';
import {
  buildOpenAIChatCompletionBody,
  type OpenAIChatMessage,
  openAIReasoningEffort,
} from '../../extractors/v2/providerAdapters';
import { DEFAULT_OPENAI_MODEL } from '../../llm/catalog';
import { imageDataUrl, textAndImageParts } from '../../llm/content';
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
import { extractJsonBlock } from './jsonExtract';
import { tryParseWithRepair } from './jsonRepair';
import { readProviderSse } from './sse';
import { toOpenAIStructuredSchema } from './structuredSchema';
import { withWebSources } from './web-sources';

/**
 * Get proxy URL from environment variables
 */
function getProxyUrl(): string | undefined {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy
  );
}

/**
 * Fetch with proxy support
 */
async function fetchWithProxy(url: string, options: RequestInit): Promise<Response> {
  // The caller owns cancellation. Leave connection, headers and body inactivity
  // limits to the transport so a healthy stream has no total duration cap.
  options.signal?.throwIfAborted();
  const proxyUrl = getProxyUrl();
  if (proxyUrl) {
    const { ProxyAgent, fetch: undiciFetch } = await import('undici');
    const dispatcher = new ProxyAgent(proxyUrl);
    try {
      return (await undiciFetch(url, {
        ...options,
        dispatcher,
      } as Parameters<typeof undiciFetch>[1])) as unknown as Response;
    } finally {
      // Graceful close drains the in-flight response, including streamed bodies.
      void dispatcher.close().catch(() => {});
    }
  }
  return fetch(url, options);
}

function requestError(error: unknown, signal?: AbortSignal): LLMProviderError {
  if (error instanceof LLMProviderError) return error;
  if (signal?.aborted)
    return new LLMProviderError('openai', undefined, 'Request cancelled', 'CANCELLED');
  const cause = error instanceof Error && 'cause' in error ? error.cause : undefined;
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined;
  const detail =
    typeof code === 'string' && /^UND_ERR_[A-Z_]+$/.test(code) ? ' (' + code + ')' : '';
  return new LLMProviderError(
    'openai',
    undefined,
    `Request failed: ${error instanceof Error ? error.message : String(error)}${detail}`
  );
}

/**
 * Carries an opaque Responses output item (`reasoning` or `web_search_call`)
 * through the assistant loop. Reasoning models need it replayed before the matching function_call
 * to continue a tool round with reasoning enabled.
 */
const OPENAI_REASONING_BLOCK = 'openai_reasoning';

/** Searches are billed one by one. A chat answer rarely needs more. */
const MAX_WEB_SEARCHES = 5;

type OpenAIResponsesInputItem = Record<string, unknown>;

interface OpenAIResponsesOutputItem {
  type?: string;
  id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  content?: Array<{
    type?: string;
    text?: string;
    refusal?: string;
    annotations?: Array<{ type?: string; url?: string; title?: string }>;
  }>;
  [key: string]: unknown;
}

interface OpenAIResponsesResult {
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: OpenAIResponsesOutputItem[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

function toOpenAIChatMessages(prompt: LLMPrompt): OpenAIChatMessage[] {
  const messages: OpenAIChatMessage[] = [];
  if (prompt.system) messages.push({ role: 'system', content: prompt.system });
  for (const message of prompt.messages) {
    const parts = textAndImageParts(message.content);
    if (parts === null) {
      messages.push({ role: message.role, content: JSON.stringify(message.content) });
    } else if (parts.every((part) => part.type === 'text')) {
      messages.push({
        role: message.role,
        content:
          typeof message.content === 'string'
            ? message.content
            : parts.map((part) => (part.type === 'text' ? part.text : '')).join(''),
      });
    } else {
      messages.push({
        role: message.role,
        content: parts.map((part) =>
          part.type === 'text'
            ? { type: 'text' as const, text: part.text }
            : { type: 'image_url' as const, image_url: { url: imageDataUrl(part) } }
        ),
      });
    }
  }
  return messages;
}

/** The assistant loop records Claude-shaped blocks. Responses continuation uses function_call items. */
function toOpenAIResponsesInput(prompt: LLMPrompt): OpenAIResponsesInputItem[] {
  const items: OpenAIResponsesInputItem[] = [];
  for (const message of prompt.messages) {
    if (typeof message.content === 'string') {
      items.push({ role: message.role, content: message.content });
      continue;
    }
    const produced = items.length;
    let text = '';
    let images: string[] = [];
    const flushText = () => {
      if (images.length > 0) {
        items.push({
          role: message.role,
          content: [
            ...(text ? [{ type: 'input_text', text }] : []),
            ...images.map((url) => ({ type: 'input_image', image_url: url })),
          ],
        });
      } else if (text) {
        items.push({ role: message.role, content: text });
      }
      text = '';
      images = [];
    };
    for (const block of message.content) {
      const media = textAndImageParts([block])?.[0];
      if (block.type === 'text' && typeof block.text === 'string') {
        text += block.text;
      } else if (media?.type === 'image' && message.role === 'user') {
        images.push(imageDataUrl(media));
      } else if (block.type === 'tool_use') {
        flushText();
        items.push({
          type: 'function_call',
          call_id: String(block.id ?? ''),
          name: String(block.name ?? ''),
          arguments: JSON.stringify(block.input ?? {}),
        });
      } else if (block.type === 'tool_result') {
        flushText();
        const content = block.content;
        items.push({
          type: 'function_call_output',
          call_id: String(block.tool_use_id ?? ''),
          output: typeof content === 'string' ? content : JSON.stringify(content ?? ''),
        });
      } else if (block.type === OPENAI_REASONING_BLOCK && block.item) {
        flushText();
        items.push(block.item as OpenAIResponsesInputItem);
      }
    }
    flushText();
    if (items.length === produced) {
      items.push({ role: message.role, content: JSON.stringify(message.content) });
    }
  }
  return items;
}

function openAIResponsesMessageText(item: OpenAIResponsesOutputItem): string {
  return (item.content ?? [])
    .map((part) =>
      part.type === 'output_text'
        ? (part.text ?? '')
        : part.type === 'refusal'
          ? (part.refusal ?? '')
          : ''
    )
    .join('');
}

function parseOpenAIToolArguments(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw ?? {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new SyntaxError('Tool call arguments are not valid JSON');
  }
}

export interface OpenAIProviderConfig {
  apiKey: string;
  model?: string;
  baseUrl?: string;
}

export class OpenAIProvider implements LLMProvider {
  readonly id = 'openai';

  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;

  constructor(config: OpenAIProviderConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? DEFAULT_OPENAI_MODEL;
    this.baseUrl = config.baseUrl ?? 'https://api.openai.com/v1';
  }

  async generate(prompt: string, options?: LLMBasicGenerateOptions): Promise<LLMGenerateResult> {
    const temperature = options?.temperature ?? 0.3;
    const maxTokens = options?.maxTokens ?? 2048;
    const url = `${this.baseUrl}/chat/completions`;

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(
          buildOpenAIChatCompletionBody({
            model: this.model,
            maxTokens,
            temperature,
            messages: [{ role: 'user', content: prompt }],
            stop: options?.stopSequences,
          })
        ),
        signal: options?.signal,
      });

      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        choices: Array<{ message: { content: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      if (!data.choices?.[0]?.message?.content) {
        throw new LLMProviderError(this.id, undefined, 'No content in response');
      }

      return {
        text: data.choices[0].message.content,
        usage: {
          inputTokens: data.usage?.prompt_tokens ?? 0,
          outputTokens: data.usage?.completion_tokens ?? 0,
        },
      };
    } catch (error) {
      throw requestError(error, options?.signal);
    }
  }

  async generateFromPrompt(prompt: LLMPrompt, options: LLMGenerateOptions): Promise<LLMResult> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;
    const url = `${this.baseUrl}/chat/completions`;

    const messages = toOpenAIChatMessages(prompt);

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(
          buildOpenAIChatCompletionBody({
            model: options.model,
            reasoningEffort: options.reasoningEffort,
            maxTokens,
            temperature,
            messages,
            stop: options.stopSequences,
          })
        ),
        signal: options?.signal,
      });

      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        choices: Array<{ message: { content: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      if (!data.choices?.[0]?.message?.content) {
        throw new LLMProviderError(this.id, undefined, 'No content in response');
      }

      return {
        text: data.choices[0].message.content,
        usage: {
          inputTokens: data.usage?.prompt_tokens ?? 0,
          outputTokens: data.usage?.completion_tokens ?? 0,
        },
      };
    } catch (error) {
      throw requestError(error, options?.signal);
    }
  }

  async *streamFromPrompt(
    prompt: LLMPrompt,
    options: LLMGenerateOptions,
    signal = options.signal
  ): AsyncGenerator<LLMTextStreamEvent> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;
    const url = `${this.baseUrl}/chat/completions`;
    const messages = toOpenAIChatMessages(prompt);

    let usage = { inputTokens: 0, outputTokens: 0 };
    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          ...buildOpenAIChatCompletionBody({
            model: options.model,
            reasoningEffort: options.reasoningEffort,
            maxTokens,
            temperature,
            messages,
            stop: options.stopSequences,
          }),
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal,
      });
      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${await response.text()}`
        );
      }
      let completed = false;
      for await (const frame of readProviderSse(response)) {
        if (frame.data === '[DONE]') {
          completed = true;
          break;
        }
        let data: {
          error?: unknown;
          choices?: Array<{ delta?: { content?: string } }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number };
        };
        try {
          data = JSON.parse(frame.data) as typeof data;
        } catch {
          throw new LLMProviderError(this.id, undefined, 'Invalid stream data');
        }
        if (data.error || frame.event === 'error')
          throw new LLMProviderError(this.id, undefined, 'Provider stream failed');
        if (data.usage) {
          usage = {
            inputTokens: data.usage.prompt_tokens ?? usage.inputTokens,
            outputTokens: data.usage.completion_tokens ?? usage.outputTokens,
          };
        }
        for (const choice of data.choices ?? []) {
          const text = choice.delta?.content;
          if (text) yield { type: 'text', text };
        }
      }
      if (!completed)
        throw new LLMProviderError(this.id, undefined, 'Stream ended before completion');
      yield { type: 'done', usage };
    } catch (error) {
      throw requestError(error, signal);
    }
  }

  async generateStructured<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    try {
      return await this.generateStructuredViaResponseFormat(prompt, schema, options);
    } catch (error) {
      // Deterministic fallback, mirrors the Claude adapter's F5 behavior.
      // OpenAI's json_schema response_format occasionally returns non-JSON
      // content (observed on gpt-5.4 × product-design, stability run).
      // Retry via generateFromPrompt + extractJsonBlock so a plain-text JSON
      // response still validates. No prompt change — the prompt already
      // instructs the model to return JSON only.
      if (
        error instanceof LLMProviderError &&
        (error.message.endsWith('Failed to parse structured response as JSON') ||
          error.message.endsWith('No content in response') ||
          error.code === 'SCHEMA_MISMATCH' ||
          (error.statusCode === 400 &&
            error.message.includes('Invalid schema for response_format')))
      ) {
        return this.generateStructuredViaText(prompt, schema, options);
      }
      throw error;
    }
  }

  private async generateStructuredViaResponseFormat<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 2048;
    const jsonSchema = toOpenAIStructuredSchema(schema);
    const url = `${this.baseUrl}/chat/completions`;

    const messages = toOpenAIChatMessages(prompt);

    try {
      const response = await fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(
          buildOpenAIChatCompletionBody({
            model: options.model,
            reasoningEffort: options.reasoningEffort,
            maxTokens,
            temperature,
            messages,
            stop: options.stopSequences,
            response_format: {
              type: 'json_schema',
              json_schema: {
                name: 'extract_data',
                schema: jsonSchema,
                strict: true,
              },
            },
          })
        ),
        signal: options?.signal,
      });

      const responseText = await response.text();

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${responseText}`
        );
      }

      const data = JSON.parse(responseText) as {
        choices: Array<{ message: { content: string | null; refusal?: string | null } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };

      const usage = {
        inputTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
      };

      // F14: refusal is a first-class signal from OpenAI's structured-output
      // API — the model declined to produce structured output (safety,
      // policy, ambiguity). Surface it with a dedicated `REFUSAL` code so
      // the resilient contract can show the refusal text to the user
      // instead of a generic "extraction failed" diagnostic. Also bail out
      // of the plain-text fallback — retrying the same prompt won't help.
      const refusal = data.choices?.[0]?.message?.refusal;
      if (typeof refusal === 'string' && refusal.length > 0) {
        throw new LLMProviderError(
          this.id,
          undefined,
          `Model refused to produce structured output: ${refusal}`,
          'REFUSAL',
          { refusalText: refusal, rawText: responseText }
        );
      }

      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new LLMProviderError(this.id, undefined, 'No content in response');
      }

      let jsonData: unknown;
      try {
        jsonData = JSON.parse(content);
      } catch {
        throw new LLMProviderError(
          this.id,
          undefined,
          'Failed to parse structured response as JSON',
          'JSON_PARSE',
          { jsonText: content, rawText: content }
        );
      }

      const parsed = schema.safeParse(jsonData);
      if (parsed.success) {
        return { data: parsed.data, usage };
      }

      throw new LLMProviderError(
        this.id,
        undefined,
        'Response JSON does not match expected schema',
        'SCHEMA_MISMATCH',
        { jsonText: content, rawText: content, issues: parsed.error.issues }
      );
    } catch (error) {
      throw requestError(error, options?.signal);
    }
  }

  private async generateStructuredViaText<T>(
    prompt: LLMPrompt,
    schema: ZodType<T>,
    options: LLMGenerateOptions
  ): Promise<StructuredResult<T>> {
    const fallbackPrompt: LLMPrompt = {
      ...prompt,
      system: [
        prompt.system,
        'Return JSON only. The response must match this JSON Schema exactly:',
        JSON.stringify(toOpenAIStructuredSchema(schema)),
      ]
        .filter(Boolean)
        .join('\n\n'),
    };
    const result = await this.generateFromPrompt(fallbackPrompt, options);
    const jsonText = extractJsonBlock(result.text);
    if (!jsonText) {
      throw new LLMProviderError(
        this.id,
        undefined,
        'Failed to parse structured response as JSON',
        'JSON_PARSE',
        { rawText: result.text }
      );
    }
    // F12: JSON.parse + deterministic repairs (strip comments, close
    // brackets, strip trailing commas).
    const repaired = tryParseWithRepair(jsonText);
    if (!repaired.ok) {
      throw new LLMProviderError(
        this.id,
        undefined,
        'Failed to parse structured response as JSON',
        'JSON_PARSE',
        { jsonText, rawText: result.text }
      );
    }

    const parsed = schema.safeParse(repaired.value);
    if (parsed.success) {
      return { data: parsed.data, usage: result.usage };
    }

    throw new LLMProviderError(
      this.id,
      undefined,
      'Response JSON does not match expected schema',
      'SCHEMA_MISMATCH',
      { jsonText, rawText: result.text, issues: parsed.error.issues }
    );
  }

  async generateWithTools(
    prompt: LLMPrompt,
    tools: ToolDefinition[],
    options: LLMGenerateOptions
  ): Promise<ToolUseResult> {
    const temperature = options.temperature ?? 0.3;
    const maxTokens = options.maxTokens ?? 8192;
    const url = `${this.baseUrl}/responses`;
    const reasoning = openAIReasoningEffort(options.model, options.reasoningEffort);
    const request = (webSearch: boolean) =>
      fetchWithProxy(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: options.model,
          ...(prompt.system ? { instructions: prompt.system } : {}),
          input: toOpenAIResponsesInput(prompt),
          tools: [
            ...tools.map((tool) => ({
              type: 'function',
              name: tool.name,
              description: tool.description,
              parameters: tool.input_schema,
              strict: false,
            })),
            ...(webSearch ? [{ type: 'web_search' }] : []),
          ],
          ...(webSearch ? { max_tool_calls: MAX_WEB_SEARCHES } : {}),
          tool_choice: 'auto',
          max_output_tokens: maxTokens,
          store: false,
          ...(options.onText ? { stream: true } : {}),
          ...(reasoning
            ? { reasoning: { effort: reasoning }, include: ['reasoning.encrypted_content'] }
            : { temperature }),
        }),
        signal: options?.signal,
      });

    try {
      let response = await request(!!options.webSearch);
      // Some models and accounts cannot search. The answer still matters.
      if (response.status === 400 && options.webSearch) {
        await response.body?.cancel();
        response = await request(false);
      }

      if (!response.ok) {
        throw new LLMProviderError(
          this.id,
          response.status,
          `API request failed: ${response.status} ${await response.text()}`
        );
      }

      const data: OpenAIResponsesResult = options.onText
        ? await this.readResponsesStream(response, options.onText, options.webSearch?.onSearch)
        : (JSON.parse(await response.text()) as OpenAIResponsesResult);
      if (data.status && !['completed', 'incomplete'].includes(data.status)) {
        throw new LLMProviderError(this.id, undefined, 'Provider did not complete the response');
      }
      const toolCalls: ToolCall[] = [];
      const blocks: ContentBlock[] = [];
      let text = '';
      let linked = '';
      let searched = false;
      try {
        for (const item of data.output ?? []) {
          if (item.type === 'web_search_call') searched = true;
          if (item.type === 'reasoning' || item.type === 'web_search_call') {
            blocks.push({ type: OPENAI_REASONING_BLOCK, item });
          } else if (item.type === 'message') {
            const itemText = openAIResponsesMessageText(item);
            if (itemText) {
              text += itemText;
              linked += withWebSources(
                itemText,
                item.content?.flatMap((part) => part.annotations ?? [])
              );
              blocks.push({ type: 'text', text: itemText });
            }
          } else if (item.type === 'function_call' && item.call_id && item.name) {
            const call = {
              id: item.call_id,
              name: item.name,
              input: parseOpenAIToolArguments(item.arguments),
            };
            toolCalls.push(call);
            blocks.push({ type: 'tool_use', ...call });
          }
        }
      } catch (error) {
        throw new LLMProviderError(
          this.id,
          undefined,
          error instanceof Error ? error.message : 'Tool call arguments are not valid JSON'
        );
      }
      const incompleteReason =
        data.status === 'incomplete' ? data.incomplete_details?.reason : undefined;
      if (data.status === 'incomplete' && toolCalls.length) {
        throw new LLMProviderError(this.id, undefined, 'Incomplete tool response');
      }
      if (!text && toolCalls.length === 0) {
        throw new LLMProviderError(
          this.id,
          undefined,
          incompleteReason
            ? `No content in response (incomplete: ${incompleteReason})`
            : 'No content in response'
        );
      }

      const stopReason =
        toolCalls.length > 0
          ? ('tool_use' as const)
          : incompleteReason === 'max_output_tokens'
            ? ('max_tokens' as const)
            : ('end_turn' as const);

      return {
        tool_calls: toolCalls,
        ...(searched ? { text: linked } : {}),
        stop_reason: stopReason,
        usage: {
          inputTokens: data.usage?.input_tokens ?? 0,
          outputTokens: data.usage?.output_tokens ?? 0,
        },
        _rawAssistantContent: blocks,
      };
    } catch (error) {
      throw requestError(error, options?.signal);
    }
  }

  // The terminal event repeats the complete response, so deltas are display only.
  private async readResponsesStream(
    response: Response,
    onText: NonNullable<LLMGenerateOptions['onText']>,
    onSearch?: NonNullable<LLMGenerateOptions['webSearch']>['onSearch']
  ): Promise<OpenAIResponsesResult> {
    for await (const frame of readProviderSse(response)) {
      if (frame.data === '[DONE]') break;
      let event: {
        type?: string;
        delta?: string;
        item?: OpenAIResponsesOutputItem;
        response?: OpenAIResponsesResult;
      };
      try {
        event = JSON.parse(frame.data) as typeof event;
      } catch {
        throw new LLMProviderError(this.id, undefined, 'Invalid stream data');
      }
      switch (event.type) {
        case 'response.output_text.delta':
          if (event.delta) await onText(event.delta);
          break;
        case 'response.output_item.added':
        case 'response.output_item.done':
          if (event.item?.type === 'web_search_call' && event.item.id)
            await onSearch?.({
              id: event.item.id,
              status: event.type.endsWith('done') ? 'completed' : 'started',
            });
          break;
        case 'response.completed':
        case 'response.incomplete':
          if (event.response) return event.response;
          break;
        case 'response.failed':
        case 'error':
          throw new LLMProviderError(this.id, undefined, 'Provider stream failed');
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

export function createOpenAIProvider(config: OpenAIProviderConfig): OpenAIProvider {
  return new OpenAIProvider(config);
}
