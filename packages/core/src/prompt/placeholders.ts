import type { PromptPlaceholder, PromptPlaceholderParseResult } from './types';

const PLACEHOLDER_KEY_RE = /^[a-z][a-z0-9_]*$/;
const PLACEHOLDER_RE = /\{\{([\s\S]*?)\}\}/g;

export function parsePromptPlaceholders(template: string): PromptPlaceholderParseResult {
  const placeholders: PromptPlaceholder[] = [];
  const issues: PromptPlaceholderParseResult['issues'] = [];
  const coveredOffsets = new Set<number>();

  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const raw = match[0];
    const start = match.index;
    const key = (match[1] ?? '').trim();
    for (let offset = start; offset < start + raw.length; offset += 1) {
      coveredOffsets.add(offset);
    }
    if (!PLACEHOLDER_KEY_RE.test(key)) {
      issues.push({
        offset: start,
        raw,
        message: `Placeholder ${raw} must contain one snake_case variable key.`,
      });
      continue;
    }
    placeholders.push({ key, raw, start, end: start + raw.length });
  }

  for (let offset = 0; offset < template.length - 1; offset += 1) {
    if (template[offset] !== '{' || template[offset + 1] !== '{' || coveredOffsets.has(offset)) {
      continue;
    }
    const closingOffset = template.indexOf('}}', offset + 2);
    const raw =
      closingOffset < 0 ? template.slice(offset) : template.slice(offset, closingOffset + 2);
    issues.push({
      offset,
      raw,
      message: `Placeholder starting at offset ${offset} is not valid double-brace syntax.`,
    });
    offset += Math.max(raw.length - 1, 1);
  }

  issues.sort((left, right) => left.offset - right.offset || left.raw.localeCompare(right.raw));
  return { placeholders, issues };
}
