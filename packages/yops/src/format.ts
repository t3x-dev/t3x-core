/**
 * Reads a list of steps from YAML: `{ yops: [...] }`, or only the list. Operations of version 1 are
 * read as well. It does not check them; doing them does.
 */
import type { YOp } from './types';
import type { Step } from './v2';
import { parseYamlDeclaration } from './yamlProfile';

export interface ParseOk {
  ok: true;
  ops: (Step | YOp)[];
}

export interface ParseError {
  ok: false;
  error: string;
}

export type ParseResult = ParseOk | ParseError;

export function parseYOpsYaml(yamlStr: string): ParseResult {
  const parsed = parseYamlDeclaration(yamlStr);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  if (Array.isArray(parsed.value)) {
    return { ok: true, ops: parsed.value as ParseOk['ops'] };
  }

  if (parsed.value && typeof parsed.value === 'object') {
    const inner = (parsed.value as { yops?: unknown }).yops;
    if (Array.isArray(inner)) {
      return { ok: true, ops: inner as ParseOk['ops'] };
    }
  }

  return {
    ok: false,
    error: 'Expected a YAML array of steps, or { yops: [...] }, got ' + typeof parsed.value,
  };
}
