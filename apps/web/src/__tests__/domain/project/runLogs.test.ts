import { describe, expect, it } from 'vitest';
import { type CheckRecord, checkRecordView } from '@/domain/project/checks';
import { orderedFindings } from '@/domain/project/runFindings';
import { excerptFilename, filterLog, logLines, logTarget, runLogs } from '@/domain/project/runLogs';
import { validationTrace } from '@/domain/project/runTrace';

const body =
  '[INFO] No error found\r\n\r\n12:01:02 WARN default missing\r\n[ERROR] Missing pin\r\n      At file:2\r\n[2026-12-01T11:24:00Z] FATAL: invalid pin\r\n';
const record: CheckRecord = {
  kind: 'validation',
  id: 'v',
  created_at: '2026-12-01',
  payload: {
    details: {
      steps: [
        { id: 'cfg', name: 'Read', log_excerpt: body, log_truncated: true },
        { id: 'bad', log_artifact_id: 'private' },
        { id: 'ok', name: 'Read', log_excerpt: 'INFO Ready' },
      ],
      findings: [
        { step_run_id: 'cfg', log_excerpt: body, line: 2 },
        { step_run_id: 'cfg', log_excerpt: 'Another excerpt' },
        { step_run_id: 'missing', log_excerpt: 'Run scope' },
      ],
    },
  },
};
function project(data: CheckRecord) {
  const view = checkRecordView(data);
  return runLogs(view, validationTrace(data), orderedFindings(view));
}

describe('Recorded logs', () => {
  it('respects CRLF, blank lines, timestamps, level tokens and literal input', () => {
    expect(logLines(body).map((r) => r.level)).toEqual(['info', '', 'warn', 'error', '', 'fatal']);
    expect(
      logLines(
        'Unexpected error\nINFO_COUNT\nWARNING: high\n[debug] N\n\u001b[31mERROR failed\u001b[0m'
      ).map((r) => r.level)
    ).toEqual(['', '', 'warn', 'debug', 'error']);
    expect(filterLog(body, '[error]', null, null).matches.map((r) => r.number)).toEqual([4]);
    expect(filterLog(body, '[', null, null).matches).toHaveLength(3);
    expect(filterLog(body, 'missing', 'error', null).matches.map((r) => r.number)).toEqual([4]);
  });
  it('keeps original line positions while jumping between errors, including the wrap', () => {
    const first = filterLog(body, 'pin', null, null);
    expect(first.nextError?.number).toBe(4);
    expect(filterLog(body, 'pin', null, '4').nextError?.number).toBe(6);
    expect(filterLog(body, 'pin', null, '6').nextError?.number).toBe(4);
    expect(filterLog(body, 'pin', 'error', '4').nextError).toBeUndefined();
    expect(filterLog(body, 'pin', 'warn', '4').current).toBeUndefined();
    expect(filterLog(body, '', 'bad', '-1').current).toBeUndefined();
  });
  it('keeps successful steps and orphan findings, reusing only a same-step excerpt', () => {
    const logs = project(record);
    expect(logs.sources).toHaveLength(4);
    expect(logs.unavailable).toBe(1);
    expect(logs.forCheck.get('ok')?.body).toBe('INFO Ready');
    const source = logs.forCheck.get('cfg')!;
    expect(logs.forFinding.get('check:cfg:0')).toBe(source);
    expect(logs.forFinding.get('check:cfg:1')?.body).toBe('Another excerpt');
    expect(logs.forFinding.get('record:0')?.body).toBe('Run scope');
    expect(logTarget(source)).toMatchObject({ line: '4', log: 'step:cfg' });
    expect(excerptFilename('v/../no', source)).toBe('v-no-step-cfg-excerpt-truncated.txt');
  });
  it('distinguishes references to unavailable runner output from an empty report', () => {
    const r = {
      ...record,
      kind: 'review' as const,
      payload: {
        snapshot: {
          transition: {
            checks: {
              runner: {
                observation: 'observed',
                runs: [{ predicate: { logs: [{ uri: 'private' }] } }],
              },
            },
          },
        },
      },
    };
    expect(project(r)).toMatchObject({ unavailable: 1, sources: [] });
    expect(project({ ...r, payload: {} })).toMatchObject({ unavailable: 0, sources: [] });
  });
});
