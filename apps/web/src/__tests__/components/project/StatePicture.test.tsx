// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { formatFileReference } from '@t3x-dev/yschema/files';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChangeValue } from '@/components/changes/ChangeValue';
import { StateValueReader } from '@/components/project/StateValueReader';
import { valueText } from '@/domain/format/valueText';
import { formatDraftValue, previewDraftValue } from '@/domain/workspaces/draftStructure';
import { ProjectDetailContext } from '@/hooks/projects/useProjectDetail';

afterEach(cleanup);

const plan = formatFileReference({ sha256: 'a'.repeat(64), name: 'BTC 日线.png' });
const close = formatFileReference({ sha256: 'b'.repeat(64), name: 'close.png' });
const inProject = (children: ReactNode) => (
  <ProjectDetailContext.Provider value={{ projectId: 'proj_1', detail: {} as never }}>
    {children}
  </ProjectDetailContext.Provider>
);

describe('pictures as values', () => {
  it('draws the picture for people in the project, and says when it cannot', () => {
    render(inProject(<StateValueReader value={{ plot: plan, plan: 'Wait' }} />));
    const picture = screen.getByRole('img', { name: 'BTC 日线.png' });
    expect(picture).toHaveAttribute('src', `/api/v1/projects/proj_1/pictures/${'a'.repeat(64)}`);
    fireEvent.error(picture);
    expect(screen.queryByRole('img', { name: 'BTC 日线.png' })).toBeNull();
    expect(screen.getByText(/picture not available/)).toBeInTheDocument();
  });

  it('gives a visitor only the name', () => {
    const { container } = render(<StateValueReader value={plan} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('BTC 日线.png');
    expect(container).not.toHaveTextContent('t3x-file');
  });

  it('shows a replaced picture as two pictures, never as two references', () => {
    const { container } = render(
      inProject(<ChangeValue kind="edited" before={plan} after={close} />)
    );
    expect(
      Array.from(container.querySelectorAll('[data-side]'), (side) => [
        side.getAttribute('data-side'),
        side.querySelector('img')?.alt,
      ])
    ).toEqual([
      ['before', 'BTC 日线.png'],
      ['after', 'close.png'],
    ]);
    expect(container.querySelector('mark')).toBeNull();
    expect(container).not.toHaveTextContent('t3x-file');
  });

  it('writes the name where only text fits', () => {
    expect(valueText({ plot: plan })).toBe('BTC 日线.png');
    expect(previewDraftValue(plan)).toBe('BTC 日线.png');
    // Text that a person edits and saves keeps the whole reference.
    expect(formatDraftValue(plan)).toBe(plan);
    expect(valueText('t3x-file: not a reference')).toBe('t3x-file: not a reference');
  });
});
