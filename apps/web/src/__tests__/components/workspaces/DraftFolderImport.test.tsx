// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DraftFolderImport } from '@/components/workspaces/DraftFolderImport';

const chosen = (path: string, text: string) => {
  const file = new File([text], path.split('/').at(-1)!);
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  Object.defineProperty(file, 'text', { value: async () => text });
  return file;
};

describe('adding a folder to a Draft', () => {
  it('waits for the moved question, then saves the move and the edit together', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined);
    render(
      <DraftFolderImport
        document={{ root: { old: { 'a.yaml': { size: 1, name: 'a', port: 80 } } } }}
        rootKey="root"
        pending={false}
        onAdd={onAdd}
        onSelectionChange={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Folder'), {
      target: {
        files: [
          chosen('config/new/a.yaml', 'size: 2\nname: a\nport: 80'),
          chosen('config/README.md', '# hi'),
          chosen('config/.git/x.yaml', 'x: 1'),
        ],
      },
    });
    expect(await screen.findByText('Was this file moved?')).toBeInTheDocument();
    expect(screen.getByText(/1 other file skipped/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to Draft' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, keep its history' }));
    expect(screen.getByText('Moved from root/old/a.yaml · 1 value changed')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Draft' }));
    await waitFor(() =>
      expect(onAdd).toHaveBeenCalledWith(
        [
          { move: { from: 'root/old', to: 'root/new' } },
          { set: { path: 'root/new/a.yaml/size', value: 2 } },
        ],
        'Move 1 file, change 1 file'
      )
    );
  });

  it('puts files at the root of a new project and saves its README on the side', async () => {
    const onAdd = vi.fn().mockResolvedValue(undefined);
    const onReadme = vi.fn().mockResolvedValue(undefined);
    render(
      <DraftFolderImport
        document={{}}
        pending={false}
        onAdd={onAdd}
        onReadme={onReadme}
        onSelectionChange={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Folder'), {
      target: {
        files: [
          chosen('shop/README.md', '# Shop'),
          chosen('shop/docs/README.md', '# Not this one'),
          chosen('shop/workflow.yaml', 'checks: [tests]'),
          chosen('shop/app/web.yaml', 'port: 80'),
        ],
      },
    });
    expect(await screen.findByText('The README of the project')).toBeInTheDocument();
    expect(screen.getByText(/1 other file skipped/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to Draft' }));
    await waitFor(() => expect(onAdd).toHaveBeenCalled());
    expect(onReadme).toHaveBeenCalledExactlyOnceWith('# Shop');
    expect(onAdd.mock.calls[0]![0]).toEqual([
      { set: { path: 'workflow.yaml', value: { checks: ['tests'] } } },
      { set: { path: 'app', value: { 'web.yaml': { port: 80 } } } },
    ]);
  });

  it('says that a broken file needs a fix, not that the project already has it', async () => {
    render(
      <DraftFolderImport
        document={{ 'plan.yaml': { name: 'a' } }}
        pending={false}
        onAdd={vi.fn()}
        onSelectionChange={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Folder'), {
      target: { files: [chosen('shop/new.yaml', 'name: [a')] },
    });
    expect(await screen.findByText(/Fix the file above and try again/)).toBeInTheDocument();
    expect(screen.queryByText(/already has these values/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add to Draft' })).toBeDisabled();
  });
});
