import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { publishWeeklyGoals } from '../packages/api/examples/publish-weekly-goals.mjs';

export async function initializeWeeklyGoalsExample(options) {
  const project = new URL(
    '../examples/official-projects/weekly-goals/project.json',
    import.meta.url
  );
  return publishWeeklyGoals(options, JSON.parse(await readFile(project, 'utf8')));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      api: { type: 'string' },
      namespace: { type: 'string' },
      receipt: { type: 'string' },
    },
  });
  const links = await initializeWeeklyGoalsExample({ ...values, token: process.env.T3X_TOKEN });
  console.log(JSON.stringify(links, null, 2));
}
