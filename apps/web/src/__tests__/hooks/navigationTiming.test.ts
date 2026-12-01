// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import {
  beginNavigationTiming,
  beginSchemaDocumentTiming,
  markNavigationTiming,
  traceNavigationRequest,
} from '@/utils/navigationTiming';

afterEach(() => {
  beginNavigationTiming('untracked');
  vi.unstubAllGlobals();
});

it('correlates eligible reads and records cancellation without tagging other destinations', () => {
  const mark = vi.fn();
  const measure = vi.fn();
  vi.stubGlobal('performance', { now: () => 1, mark, measure });
  const headers = new Headers();

  beginNavigationTiming('schemas');
  const first = traceNavigationRequest('/api/v1/projects/p', 'GET', headers);
  const second = traceNavigationRequest(
    '/api/v1/projects/p/schema-studio/preview',
    'POST',
    headers
  );
  const id = first?.headers.get('x-t3x-interaction-id');
  expect(id).toBeTruthy();
  expect(second?.headers.get('x-t3x-interaction-id')).toBe(id);
  expect(first?.headers.get('x-request-id')).not.toBe(second?.headers.get('x-request-id'));
  expect(headers.has('x-t3x-interaction-id')).toBe(false);
  expect(
    traceNavigationRequest('https://external.example/api/v1/projects', 'GET', headers)
  ).toBeUndefined();
  expect(traceNavigationRequest('/api/v1/projects/p', 'DELETE', headers)).toBeUndefined();

  first?.finish(404);
  second?.finish('cancelled');
  expect(measure.mock.calls.map(([, options]) => options.detail.outcome)).toEqual([
    404,
    'cancelled',
  ]);
  markNavigationTiming('schemas', 'shell');
  markNavigationTiming('schemas', 'ready');
  expect(mark.mock.calls.map(([name]) => name)).toContain('t3x:navigation:schemas:ready');
  expect(traceNavigationRequest('/api/v1/projects/p', 'GET', headers)).toBeUndefined();
});

it.each([
  ['checks', 'checks'],
  ['reviews', 'pull-requests'],
])('correlates a %s list with the browser interaction', (surface, route) => {
  const mark = vi.fn();
  const measure = vi.fn();
  vi.stubGlobal('performance', { now: () => 1, mark, measure });
  beginNavigationTiming(surface);
  const trace = traceNavigationRequest(`/api/v1/projects/p/${route}`, 'GET', new Headers());
  const id = trace?.headers.get('x-t3x-interaction-id');
  expect(id).toBeTruthy();
  expect(mark).toHaveBeenCalledWith(`t3x:navigation:${surface}:click`, {
    detail: { interactionId: id },
  });
});

it('links a cold Schema document to its upstream request and has no click mark', () => {
  const mark = vi.fn();
  vi.stubGlobal('performance', { now: () => 1, mark, measure: vi.fn() });
  const id = '352f024b-bc91-426a-a3ed-dcd88ab0d054';
  beginSchemaDocumentTiming(id);
  markNavigationTiming('schemas', 'shell');
  expect(mark.mock.calls.map(([name]) => name)).toEqual([
    't3x:navigation:schemas:document',
    't3x:navigation:schemas:shell',
  ]);
  expect(mark).toHaveBeenCalledWith('t3x:navigation:schemas:document', {
    startTime: 0,
    detail: { interactionId: id, requestId: id },
  });
  expect(
    traceNavigationRequest('/api/v1/projects/p', 'GET', new Headers())?.headers.get(
      'x-t3x-interaction-id'
    )
  ).toBe(id);
});

it('records a slow page beyond the old navigation window', () => {
  const now = vi.fn(() => 0);
  const mark = vi.fn();
  vi.stubGlobal('performance', { now, mark, measure: vi.fn() });
  beginNavigationTiming('state');
  now.mockReturnValue(19_000);
  markNavigationTiming('state', 'ready');
  expect(mark.mock.calls.map(([name]) => name)).toContain('t3x:navigation:state:ready');
});
