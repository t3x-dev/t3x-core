import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const palette = postcss.parse(readFileSync(path.join(root, 'styles/design-variants.css'), 'utf8'));

function value(property: string, selector?: string) {
  const values: string[] = [];
  palette.walkDecls(property, (decl) => {
    if (!selector || (decl.parent?.type === 'rule' && decl.parent.selector.includes(selector))) {
      values.push(decl.value);
    }
  });
  expect(values, property).toHaveLength(1);
  return values[0];
}

function luminance(hex: string) {
  const rgb =
    hex.length === 4
      ? hex
          .slice(1)
          .split('')
          .map((digit) => digit.repeat(2))
      : hex.slice(1).match(/../g);
  if (!rgb || rgb.length !== 3) throw new Error(hex);
  const [red, green, blue] = rgb.map((channel) => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function lightAndDark(property: string) {
  const pair = value(property).match(/^light-dark\((#[0-9a-f]+),\s*(#[0-9a-f]+)\)$/i);
  if (!pair) throw new Error(property);
  return pair.slice(1).map(luminance);
}

describe('Appearance palette', () => {
  it('derives the selection tint, solid button and keyboard focus from the same action', () => {
    expect(value('--action-soft')).toContain('var(--action)');
    expect(value('--ring')).toBe('var(--action)');
    expect(value('accent-color')).toBe('var(--action)');
    expect(value('--color-brand')).toBe('var(--action)');
    expect(value('--primary')).toBe('var(--action)');
    expect(value('--accent-commit')).toBe('var(--action)');
    expect(value('--accent-commit-soft')).toBe('var(--action-soft)');
    expect(value('--action-hover')).toContain('var(--action)');
    expect(value('--action-pressed')).toContain('var(--action)');
    expect(value('--primary-foreground')).toBe('var(--on-accent)');
  });

  it('keeps named samples independent of the saved accent and Commit blue', () => {
    for (const name of ['blue', 'purple', 'teal']) {
      expect(value(`--swatch-${name}`)).toMatch(/^light-dark\(/);
      expect(value('--action', name === 'blue' ? ':root' : `[data-accent-color="${name}"]`)).toBe(
        `var(--swatch-${name})`
      );
    }
    expect(value('--commit')).toBe('var(--swatch-blue)');
  });

  it('keeps the foreground legible on solid actions in both modes', () => {
    const text = lightAndDark('--on-accent');
    for (const role of [
      'swatch-blue',
      'swatch-purple',
      'swatch-teal',
      'status-error',
      'status-success',
      'status-warning',
    ]) {
      lightAndDark(`--${role}`).forEach((background, mode) => {
        const contrast =
          (Math.max(background, text[mode]) + 0.05) / (Math.min(background, text[mode]) + 0.05);
        expect(contrast, `${role}, ${mode === 0 ? 'light' : 'dark'}`).toBeGreaterThanOrEqual(4.5);
      });
    }
  });

  it('does not shadow shared action roles in page, overlay or component styles', () => {
    const shadows: string[] = [];
    const roles =
      /^--(action(-soft|-hover|-pressed)?|accent-commit(-soft)?|commit|ring|primary(-foreground)?|on-accent|color-brand(-hover)?|design-link|design-solid|workbench-link|repo-selected)$/;
    for (const file of readdirSync(root, { recursive: true })) {
      if (!file.endsWith('.css') || file === path.join('styles', 'design-variants.css')) continue;
      const css = postcss.parse(readFileSync(path.join(root, file), 'utf8'));
      css.walkDecls(roles, (decl) => {
        shadows.push(`${file}:${decl.source?.start?.line} ${decl.prop}`);
      });
    }
    expect(shadows).toEqual([]);
  });

  it('resolves color roles and keeps native controls on the selected accent', () => {
    const defined = new Set<string>();
    const nativeOverrides: string[] = [];
    const references = new Map<string, string>();
    const colorRole =
      /var\(\s*(--(?:accent|action|brand|color|commit|focus|identity|primary|ring|status|stroke|surface|text|blue|purple|teal)(?:-[\w-]+)?)\s*[,)]/g;
    for (const file of readdirSync(root, { recursive: true })) {
      if (!/\.(css|tsx?)$/.test(file) || file.startsWith('__tests__')) continue;
      const source = readFileSync(path.join(root, file), 'utf8');
      if (file.endsWith('.css')) {
        const css = postcss.parse(source);
        css.walkDecls(/^--/, ({ prop }) => {
          defined.add(prop);
        });
        css.walkDecls('accent-color', ({ value }) => {
          if (!['var(--action)', 'var(--accent-commit)'].includes(value)) {
            nativeOverrides.push(`${file}: ${value}`);
          }
        });
      } else if (/\baccent-[a-z]+-\d+\b/.test(source)) {
        nativeOverrides.push(file);
      }
      for (const [, role] of source.matchAll(colorRole)) references.set(role, file);
    }
    expect(nativeOverrides).toEqual([]);
    expect([...references].filter(([role]) => !defined.has(role))).toEqual([]);
  });
});
