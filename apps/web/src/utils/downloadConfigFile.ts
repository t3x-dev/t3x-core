import { downloadTextFile } from './downloadTextFile';

/** Save one file of a project under its own name, holding only what is in it. */
export async function downloadConfigFile(name: string, value: unknown) {
  if (/\.json$/i.test(name)) {
    downloadTextFile(name, `${JSON.stringify(value, null, 2)}\n`, 'application/json');
    return;
  }
  const { dump } = await import('js-yaml');
  downloadTextFile(name, dump(value, { lineWidth: -1, noRefs: true }), 'application/yaml');
}
