import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const folder = resolve(__dirname, '../../components/settings');

// Some settings only show for a hosted account with a plan, so nobody sees here when a style is gone.
it('every style that a settings part uses exists', () => {
  const missing = readdirSync(folder)
    .filter((file) => file.endsWith('.tsx'))
    .flatMap((file) => {
      const source = readFileSync(resolve(folder, file), 'utf8');
      return [...source.matchAll(/import (\w+) from '\.\/([^']+\.module\.css)'/g)].flatMap(
        ([, name, sheet]) => {
          const css = readFileSync(resolve(folder, sheet!), 'utf8');
          const classes = new Set([...css.matchAll(/\.([A-Za-z_][\w-]*)/g)].map(([, own]) => own));
          return [...source.matchAll(new RegExp(`\\b${name}\\.(\\w+)`, 'g'))]
            .filter(([, used]) => !classes.has(used))
            .map(([, used]) => `${file}: .${used}`);
        }
      );
    });
  expect(missing).toEqual([]);
});
