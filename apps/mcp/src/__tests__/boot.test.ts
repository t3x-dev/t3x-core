/**
 * MCP server boot smoke test.
 *
 * Catches regressions where the factory fails to initialise, silently drops
 * tools, or desyncs from the documented toolset names. Cheap: no DB, no LLM,
 * no network — just constructs the factory and inspects the registered tools.
 */

import { createMcpServer } from '@t3x-dev/mcp-lib';
import { describe, expect, it } from 'vitest';

const CORE_TOOLS = [
  't3x_query',
  't3x_commit',
  't3x_edit',
  't3x_extract',
  't3x_resolve_repository',
  't3x_committed_state',
  't3x_open_workspace',
];

describe('mcp server boot', () => {
  it('registers the full core + advanced toolset', () => {
    const { server, tools } = createMcpServer({ toolsets: ['core', 'advanced'] });

    expect(server).toBeDefined();
    const names = tools.map((tool) => tool.name);
    expect(names.sort()).toEqual([...CORE_TOOLS, 't3x_diff', 't3x_merge', 't3x_admin'].sort());
  });

  it('filters to the core toolset when advanced is omitted', () => {
    const { tools } = createMcpServer({ toolsets: ['core'] });
    expect(tools.map((tool) => tool.name).sort()).toEqual([...CORE_TOOLS].sort());
  });

  it('registers the opt-in transition toolset without changing the default surface', () => {
    const { tools } = createMcpServer({ toolsets: ['transition'] });

    expect(tools.map((tool) => tool.name)).toEqual([
      'propose_transition',
      'inspect_transition',
      'verify_transition',
      'attach_statement',
      'decide_transition',
      'commit_transition',
      't3x_draft_review',
      't3x_commit_result',
    ]);
  });

  it('deduplicates when a toolset is listed twice', () => {
    const { tools } = createMcpServer({ toolsets: ['core', 'core'] });
    const names = tools.map((t) => t.name);
    expect(names.sort()).toEqual([...CORE_TOOLS].sort());
  });
});
