import { writeSync } from 'node:fs';

export function recordProcessDiagnostic(
  event: string,
  details: Record<string, unknown> = {}
): void {
  try {
    // Synchronous stderr survives process.exit(), unlike the development log transport.
    writeSync(
      2,
      `${JSON.stringify({
        component: 't3x-api-process',
        event,
        timestamp: new Date().toISOString(),
        pid: process.pid,
        ppid: process.ppid,
        ...details,
      })}\n`
    );
  } catch {
    // A closed stderr must not change the original exit behavior.
  }
}

export function installProcessDiagnostics(): void {
  recordProcessDiagnostic('started', { node: process.version });
  process.on('exit', (code) => recordProcessDiagnostic('exit', { code }));
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    recordProcessDiagnostic('uncaught_exception', { origin, error: error.stack ?? error.message });
  });
}
