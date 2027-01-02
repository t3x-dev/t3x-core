// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { JsonBlock, JsonDocument } from '@/components/shared/JsonView';
import { WorkspaceReviewCodeView } from '@/components/workspaces/WorkspaceReviewCodeView';
import { jsonFromYaml, jsonLinePaths } from '@/domain/format/json';

const writeText = vi.fn();
beforeEach(() => {
  localStorage.clear();
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
});
const button = (name: string | RegExp) => screen.getByRole('button', { name });

it('retains exact escaped keys, numeric exponents, empty containers and untrusted text', () => {
  const value = {
    'a"b': [1e21, -1.1e-8, true, false, null, 'null', '', 'line\n}', [], {}],
    '': '<img src=x onerror=alert(1)>',
    中文: '🚀',
  };
  const { container } = render(<JsonBlock value={value} />);
  expect(container.querySelector('pre')!.textContent).toBe(JSON.stringify(value, null, 2));
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('1e+21').className).toBe(screen.getByText('-1.1e-8').className);
  expect(screen.getByText('null').className).not.toBe(screen.getByText('"null"').className);
  expect(screen.getByText(JSON.stringify('a"b')).className).toBe(
    screen.getByText('"中文"').className
  );
  expect(screen.getAllByRole('button', { name: /Collapse/ })).toHaveLength(2);
});

it('copies the full original, retains inner folds and resets on a new payload', async () => {
  const value = { nodes: [{ id: 'a' }], relations: [1, 2] };
  const { container, rerender } = render(<JsonBlock value={value} />);
  fireEvent.click(button('Collapse lines 3–5'));
  fireEvent.click(button('Collapse lines 2–6'));
  expect(container).not.toHaveTextContent('"id"');
  expect(container).toHaveTextContent('"relations"');
  fireEvent.click(button('Copy JSON'));
  await screen.findByRole('button', { name: 'Copied JSON' });
  expect(writeText).toHaveBeenCalledWith(JSON.stringify(value, null, 2));
  fireEvent.click(button('Expand lines 2–6'));
  expect(button('Expand lines 3–5')).toBeVisible();
  rerender(<JsonBlock value={{ nodes: [{ id: 'b' }] }} />);
  expect(container).toHaveTextContent('"b"');
  expect(button('Copy JSON')).toBeVisible();
});

it('separates absence from null and reports clipboard failure', async () => {
  const { container, rerender } = render(<JsonBlock value={undefined} fallback="Absent" />);
  expect(container).toHaveTextContent('Absent');
  expect(screen.queryByRole('button')).toBeNull();
  rerender(<JsonBlock value={null} />);
  expect(container).toHaveTextContent('null');
  writeText.mockRejectedValueOnce(new Error('denied'));
  fireEvent.click(button('Copy JSON'));
  expect(await screen.findByText('Could not copy JSON.')).toBeVisible();
});

it('bounds mounted rows, navigates to distant matches and restores folding after search', async () => {
  const value = Array.from({ length: 1300 }, (_, i) => (i === 20 || i === 1299 ? 'Needle' : i));
  const { container } = render(<JsonDocument value={value} />);
  const rows = () => container.querySelectorAll('[data-line]');
  expect(rows().length).toBeLessThanOrEqual(400);
  fireEvent.click(button(/^Next 400 lines/));
  expect(rows()[0]).toHaveAttribute('data-line', '400');
  fireEvent.click(button(/^Previous 400/));
  fireEvent.click(button('Collapse lines 1–1302'));
  expect(rows()).toHaveLength(1);
  const search = screen.getByRole('searchbox');
  fireEvent.change(search, { target: { value: 'needle' } });
  expect(screen.getByText('1 of 2')).toBeVisible();
  fireEvent.click(button('Next match'));
  expect(container.querySelector('[data-match]')).toHaveAttribute('data-line', '1300');
  expect(rows().length).toBeLessThanOrEqual(400);
  fireEvent.change(search, { target: { value: '' } });
  expect(rows()).toHaveLength(1);
  fireEvent.click(button('Copy JSON'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(JSON.stringify(value, null, 2)));
});

it('does not treat strings as containers and indexes escaped keys and array members', () => {
  const value = { rows: [{ 'a"b': ['[', '}', 2] }, {}, null] };
  expect(jsonLinePaths(JSON.stringify(value, null, 2).split('\n'))).toEqual([
    null,
    'rows',
    'rows/0',
    'rows/0/a"b',
    'rows/0/a"b/0',
    'rows/0/a"b/1',
    'rows/0/a"b/2',
    'rows/0/a"b',
    'rows/0',
    'rows/1',
    'rows/2',
    'rows',
    null,
  ]);
  expect(jsonFromYaml('bad: [')).toBeNull();
});

const props = { branch: 'main', rootKey: 'example', validationReady: false };
it('keeps Review selection independent from folds, and copies only the selected result', async () => {
  const onSelectPath = vi.fn();
  const review = {
    lines: [{ text: 'old: removed', kind: 'removed' as const, path: 'old' }],
    selectedPath: 'rows/0/id',
    onSelectPath,
    statusLabel: 'Fixed snapshot',
  };
  const { container } = render(
    <WorkspaceReviewCodeView
      {...props}
      yamlText={'day: 2026-12-24\nrows:\n  - id: 1\n  - id: 2'}
      review={review}
    />
  );
  fireEvent.click(screen.getByRole('tab', { name: 'JSON' }));
  expect(button(/Select code path rows\/0\/id,/)).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(button(/Select code path rows\/1\/id,/));
  expect(onSelectPath).toHaveBeenCalledWith('rows/1/id');
  fireEvent.click(button(/^Collapse lines 3–/));
  expect(onSelectPath).toHaveBeenCalledTimes(1);
  expect(container.querySelector('button button')).toBeNull();
  fireEvent.click(button('Copy JSON result'));
  await screen.findByRole('button', { name: 'Copied code' });
  expect(JSON.parse(writeText.mock.calls[0][0])).toEqual({
    day: '2026-12-24',
    rows: [{ id: 1 }, { id: 2 }],
  });
  fireEvent.click(button('Find in code'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '"id": ' } });
  expect(screen.getByText('1 of 2')).toBeVisible();
  fireEvent.click(button('Next match'));
  expect(container.querySelector('[data-match]')).toHaveTextContent('"id": 2');
  expect(
    Array.from(container.querySelectorAll('[data-match] mark'), (node) => node.textContent).join('')
  ).toBe('"id":');
});

it('never copies a synthetic parse error and retains Raw YAML after failed conversion', async () => {
  render(<WorkspaceReviewCodeView {...props} yamlText="bad: [" />);
  fireEvent.click(screen.getByRole('tab', { name: 'JSON' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Cannot display');
  expect(button('Copy JSON code')).toBeDisabled();
  fireEvent.click(screen.getByRole('tab', { name: 'Raw' }));
  fireEvent.click(button('Copy YAML code'));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('bad: ['));
});
