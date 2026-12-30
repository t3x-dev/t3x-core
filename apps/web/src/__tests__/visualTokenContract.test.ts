import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS = ['app', 'components', 'utils'];
const EXTENSIONS = new Set(['.ts', '.tsx']);
const FORBIDDEN_TAILWIND_COLOR =
  /\b(?:bg|text|border|ring|from|via|to|decoration|fill|stroke|shadow)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d{1,3})?\b/g;
const FORBIDDEN_ABSOLUTE_TAILWIND_COLOR =
  /(?<![\w-])(?:bg|text|border|ring|from|via|to|decoration|fill|stroke|shadow)-(?:black|white)(?:\/\d{1,3})?\b/g;
const FORBIDDEN_TAILWIND_GRADIENT = /\bbg-gradient-to-[a-z]+\b/g;
const FORBIDDEN_LITERAL_HEX = /#[0-9a-fA-F]{6,8}\b/g;
const FORBIDDEN_HIGH_INTENSITY_SHADOW = /\bshadow-(?:xl|2xl)\b/g;
const FORBIDDEN_RAW_RGBA = /rgba\([^)]*\)/g;

const ALLOWED_FILES = new Set([
  // Logo glyphs are brand assets, not page or component color roles.
  'components/chat/sidebar/LogoIcon.tsx',
]);

const RAW_RGBA_ALLOWED_FILES = new Set([
  // Legacy animation CSS assembled in TS strings; tokenization is tracked separately.
  'utils/pageAnimations.ts',
]);

function collectFiles(dir: string, files: string[] = [], extensions = EXTENSIONS): string[] {
  if (!existsSync(dir)) return files;

  for (const entry of readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      collectFiles(fullPath, files, extensions);
      continue;
    }
    if (extensions.has(path.extname(fullPath))) {
      files.push(fullPath);
    }
  }

  return files;
}

function lineNumberForOffset(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length;
}

function collectViolations(patterns: RegExp[], allowedFiles = ALLOWED_FILES): string[] {
  const violations: string[] = [];

  for (const scanDir of SCAN_DIRS) {
    for (const file of collectFiles(path.join(ROOT, scanDir))) {
      const relative = path.relative(ROOT, file).split(path.sep).join('/');
      if (allowedFiles.has(relative)) continue;

      const content = readFileSync(file, 'utf8');
      for (const pattern of patterns) {
        pattern.lastIndex = 0;
        for (const match of content.matchAll(pattern)) {
          violations.push(
            `${relative}:${lineNumberForOffset(content, match.index ?? 0)} ${match[0]}`
          );
        }
      }
    }
  }

  return violations;
}

describe('visual token contract', () => {
  it('keeps application UI classes on semantic tokens instead of naked Tailwind hues', () => {
    expect(
      collectViolations([
        FORBIDDEN_TAILWIND_COLOR,
        FORBIDDEN_ABSOLUTE_TAILWIND_COLOR,
        FORBIDDEN_TAILWIND_GRADIENT,
        FORBIDDEN_LITERAL_HEX,
      ])
    ).toEqual([]);
  });

  it('keeps modal and panel elevation on tokenized shadows', () => {
    expect(collectViolations([FORBIDDEN_HIGH_INTENSITY_SHADOW])).toEqual([]);
  });

  it('keeps raw rgba out of TS/TSX application UI except documented platform shims', () => {
    expect(collectViolations([FORBIDDEN_RAW_RGBA], RAW_RGBA_ALLOWED_FILES)).toEqual([]);
  });

  const styleSheets = collectFiles(ROOT, [], new Set(['.css'])).map((file) => ({
    name: path.relative(ROOT, file).split(path.sep).join('/'),
    content: readFileSync(file, 'utf8'),
  }));

  it('keeps corners on the shared scale', () => {
    const literal = styleSheets.flatMap(({ name, content }) =>
      Array.from(content.matchAll(/border(?:-[a-z]+)*-radius:([^;}]*)/g))
        .filter(([, value]) => /(?<![\w.])(?:[3-9]|[1-9]\d+)(?:\.\d+)?px/.test(value ?? ''))
        .filter(([, value]) => !/^\s*(?:999|9999)px\s*$/.test(value ?? ''))
        .map(([rule]) => name + ' ' + rule.trim())
    );
    expect(literal).toEqual([]);
  });

  it('does not add more fixed colors to components', () => {
    // The posters on Discover are artwork with their own colors. No working page copies them.
    const posters = 'components/explore/showcase/';
    const fixed = styleSheets
      .filter(({ name }) => name.startsWith('components/') && !name.startsWith(posters))
      .flatMap(({ content }) =>
        Array.from(
          content.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi)
        )
      );
    // Provider logos, artwork and older screens hold these. Use a shared color for anything new.
    expect(fixed.length).toBeLessThanOrEqual(48);
  });

  it('does not add more text below 12px', () => {
    const inStyles = styleSheets.reduce(
      (total, { content }) =>
        total + (content.match(/font-size:\s*(?:[0-9]|1[01])(?:\.\d+)?px/g)?.length ?? 0),
      0
    );
    const inClasses = collectFiles(ROOT)
      .filter((file) => !file.includes('__tests__'))
      .reduce(
        (total, file) =>
          total +
          (readFileSync(file, 'utf8').match(/text-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/g)?.length ?? 0),
        0
      );
    // Older screens still hold these. Lower the limits as they are retired.
    expect(inStyles).toBeLessThanOrEqual(94);
    expect(inClasses).toBeLessThanOrEqual(197);
  });

  /** Declarations that leave a shared scale. Discover's posters are artwork. */
  const strays = (rule: RegExp, allowed: (value: string) => boolean) =>
    styleSheets
      .filter(({ name }) => name.startsWith('components/') && !name.includes('explore/showcase/'))
      .flatMap(({ name, content }) =>
        Array.from(content.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(rule))
          .filter(([, value]) => !allowed(value ?? ''))
          .map(([found]) => name + ' ' + found.trim())
      );
  // Schema and the classic workspace still hold most of these. Lower the limits, never raise them.
  it.each([
    [
      'text sizes',
      /font-size:\s*(\d+(?:\.\d+)?)px/g,
      (value: string) => ['13', '14', '15', '16', '18', '24'].includes(value),
      329,
    ],
    [
      'text weights',
      /font-weight:\s*(\d+)/g,
      (value: string) => ['400', '500', '600'].includes(value),
      46,
    ],
    [
      'distances between parts',
      /(?<![\w-])gap:\s*([^;}]+)/g,
      (value: string) =>
        !/\d+px/.test(value) ||
        (value.match(/\d+(?=px)/g) ?? []).every((n) =>
          ['0', '1', '2', '4', '8', '12', '16', '20', '24', '32'].includes(n)
        ),
      162,
    ],
    [
      'shadows',
      /box-shadow:\s*([^;}]+)/g,
      (value: string) => /none|var\(--shadow|inset|0 0 0 /.test(value),
      24,
    ],
    [
      'motion times',
      /transition(?:-duration)?:\s*([^;}]+)/g,
      (value: string) => !/(?<![\w-])\d*\.?\d+m?s/.test(value),
      12,
    ],
  ] as const)('does not add %s outside the shared scale', (_, rule, allowed, limit) => {
    expect(strays(rule, allowed).length).toBeLessThanOrEqual(limit);
  });
});
