import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const moduleUrl = new URL('./processDiagnostics.ts', import.meta.url).href;

function runChild(source: string) {
  return spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '--input-type=module',
      '--eval',
      `import { installProcessDiagnostics, recordProcessDiagnostic } from ${JSON.stringify(moduleUrl)};
       ${source}`,
    ],
    { encoding: 'utf8', timeout: 10_000 }
  );
}

function diagnostics(stderr: string) {
  return stderr
    .split('\n')
    .filter((line) => line.startsWith('{"component":"t3x-api-process"'))
    .map((line) => JSON.parse(line));
}

describe('process diagnostics', () => {
  it('writes lifecycle records before an immediate exit', () => {
    const child = runChild(`
      installProcessDiagnostics();
      recordProcessDiagnostic('shutdown_signal', { signal: 'SIGTERM' });
      process.exit(7);
    `);

    expect(child.error).toBeUndefined();
    expect(child.status).toBe(7);
    const records = diagnostics(child.stderr);
    expect(records.map((record) => record.event)).toEqual(['started', 'shutdown_signal', 'exit']);
    expect(records[0]).toMatchObject({
      pid: child.pid,
      ppid: process.pid,
      node: process.version,
    });
    expect(records[1].signal).toBe('SIGTERM');
    expect(records[2].code).toBe(7);
  });

  it.each([
    ['uncaughtException', 'setImmediate(() => { throw new Error("diagnostic crash probe"); });'],
    ['unhandledRejection', 'Promise.reject(new Error("diagnostic crash probe"));'],
  ])('preserves the default fatal behavior for %s', (origin, source) => {
    const child = runChild(`installProcessDiagnostics(); ${source}`);

    expect(child.error).toBeUndefined();
    expect(child.status).toBe(1);
    expect(child.stderr).toContain('Error: diagnostic crash probe');
    const records = diagnostics(child.stderr);
    expect(records.find((record) => record.event === 'uncaught_exception')).toMatchObject({
      origin,
    });
    expect(records.at(-1)).toMatchObject({ event: 'exit', code: 1 });
  });

  it('does not change the exit code when stderr is closed', () => {
    const child = runChild(`
      const { closeSync } = await import('node:fs');
      closeSync(2);
      installProcessDiagnostics();
      process.exit(9);
    `);

    expect(child.error).toBeUndefined();
    expect(child.status).toBe(9);
  });
});
