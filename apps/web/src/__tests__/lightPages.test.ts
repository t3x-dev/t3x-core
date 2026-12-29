import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';

const src = resolve(__dirname, '..');
const ENGINES = new Set(['@t3x-dev/core', '@t3x-dev/yops', '@t3x-dev/yschema']);
const IMPORTS = /(?:^|\n)(?:import|export)\s+(?!type\b)([^;]*?)\s*from\s+'([^']+)'/g;

function fileFor(from: string, name: string) {
  const base = name.startsWith('@/') ? resolve(src, name.slice(2)) : resolve(dirname(from), name);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
    (path) => existsSync(path) && statSync(path).isFile()
  );
}

/** The chain of files through which a page loads a whole engine package, if there is one. */
function engineChain(page: string) {
  const queue = [[resolve(src, page)]];
  const seen = new Set(queue[0]);
  for (const chain of queue) {
    const file = chain.at(-1)!;
    for (const [, names, from] of readFileSync(file, 'utf8').matchAll(IMPORTS)) {
      const typesOnly = /^\{(?:\s*type\s+[^,}]+,?)+\s*\}$/.test(names!);
      if (ENGINES.has(from!) && !typesOnly)
        return [...chain.map((path) => path.slice(src.length + 1)), from!];
      if (!/^[@.]\//.test(from!) && !from!.startsWith('../')) continue;
      const next = fileFor(file, from!);
      if (!next || seen.has(next) || !/\.tsx?$/.test(next)) continue;
      seen.add(next);
      queue.push([...chain, next]);
    }
  }
  return null;
}

// Loading a whole engine adds about 600 KB to a page. These pages only need small helpers,
// such as '@t3x-dev/yops/canonical'.
it.each([
  'app/layout.tsx',
  'app/page.tsx',
  'app/repositories/page.tsx',
  'app/explore/page.tsx',
  'app/settings/page.tsx',
  'app/settings/connections/page.tsx',
])('%s does not load a whole engine package', (page) => {
  expect(engineChain(page)).toBeNull();
});

it('finds the engine on a page that uses it', () => {
  expect(engineChain('components/schemas/SchemaYamlEditor.tsx')).not.toBeNull();
});
