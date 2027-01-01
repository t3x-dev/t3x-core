// @vitest-environment jsdom
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SchemaYamlEditor } from '@/components/schemas/SchemaYamlEditor';

vi.mock('@/components/workspaces/WorkspaceYOpsEditor', () => ({
  WorkspaceYOpsEditor: ({
    ariaLabel,
    value,
    onChange,
    readOnly,
  }: {
    ariaLabel: string;
    value: string;
    onChange: (value: string) => void;
    readOnly: boolean;
  }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      readOnly={readOnly}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
const initial = {
  yschema: '0.1',
  name: 'example',
  nodes: { item: { slots: { title: { type: 'string' } } } },
};
function setup() {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onOpenChange = vi.fn();
  const props = {
    open: true,
    onOpenChange,
    initialDefinition: initial,
    workspaceTitle: 'Main workspace',
    onSave,
  };
  const view = render(<SchemaYamlEditor {...props} />);
  const change = (value: string) =>
    fireEvent.change(screen.getByLabelText('Schema definition YAML editor'), { target: { value } });
  return { ...view, props, onSave, onOpenChange, change };
}
const edited =
  "yschema: '0.1'\nname: example\nnodes: {}\nrules:\n  - id: documented\n    description: Human review\n";

describe('Schema YAML editor', () => {
  it('takes a pasted Schema with its own name and keeps the name of this one', async () => {
    const { change, onSave } = setup();
    expect(screen.queryByText(/stay as they were/)).toBeNull();
    change(edited.replace('name: example', 'name: another\nversion: "7"'));
    expect(screen.getByText(/stay as they were/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const [saved] = onSave.mock.calls[0];
    expect(saved).toMatchObject({ name: 'example', rules: [{ id: 'documented' }] });
    expect(saved).not.toHaveProperty('version');
  });

  it('keeps advanced settings in the draft and closes with Done', async () => {
    const { change, onSave, onOpenChange } = setup();
    change(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ rules: [{ id: 'documented', description: 'Human review' }] }),
      'Edit Schema YAML.'
    );
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('preserves input during parent refresh', () => {
    const { change, rerender, props } = setup();
    change(`${edited}description: still editing\n`);
    rerender(<SchemaYamlEditor {...props} initialDefinition={{ nodes: {} }} />);
    expect(screen.getByLabelText('Schema definition YAML editor')).toHaveValue(
      `${edited}description: still editing\n`
    );
  });

  it.each([
    'nodes: [',
    '',
    'nodes: {}',
    'yschema: 0.1\nnodes: {}',
  ])('rejects invalid or incomplete YAML before it reaches the draft: %s', (source) => {
    const { change, onSave } = setup();
    change(source);
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Done' })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('stays open with the edits when they cannot be kept', async () => {
    const { change, onSave, onOpenChange } = setup();
    onSave.mockRejectedValue(new Error('Revision conflict'));
    change(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Revision conflict'));
    expect(screen.getByLabelText('Schema definition YAML editor')).toHaveValue(edited);
    expect(screen.getByText('Save failed · edits kept')).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('guards close inline and allows retaining or discarding YAML changes', () => {
    const { change, onOpenChange } = setup();
    change(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Schema definition YAML editor')).toHaveValue(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Close', exact: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard YAML edits' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('locks editing during save and prevents duplicate submissions', async () => {
    const { change, onSave, onOpenChange } = setup();
    let finish!: () => void;
    onSave.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        })
    );
    change(edited);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.getByLabelText('Schema definition YAML editor')).toHaveAttribute('readonly');
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });
});
