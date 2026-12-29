import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const folder = new URL('../../.changeset/', import.meta.url);
const { ignore } = JSON.parse(readFileSync(new URL('config.json', folder), 'utf8'));

test('a changeset never mixes released packages with ignored ones', () => {
  const mixed = readdirSync(folder)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .filter((file) => {
      const [, header = ''] = readFileSync(new URL(file, folder), 'utf8').split(/^---$/m);
      const names = [...header.matchAll(/^['"]?([^'":\s]+)['"]?\s*:/gm)].map(([, name]) => name);
      const ignored = names.filter((name) => ignore.includes(name)).length;
      return ignored > 0 && ignored < names.length;
    });
  // Changesets refuses to make a version while one of these exists.
  assert.deepEqual(mixed, [], `Leave ${ignore.join(', ')} out of these changesets`);
});
