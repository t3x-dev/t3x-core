// @vitest-environment jsdom
import '@testing-library/jest-dom';
import type { AssistantSchemaSettingsView } from '@t3x-dev/api-client';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { SchemaProposals } from '@/components/schemas/SchemaProposals';
import { useSchemaProposals } from '@/hooks/schemas/useSchemaProposals';

const hook = vi.hoisted(() => ({
  record: null as AssistantSchemaSettingsView | null,
  generate: vi.fn(),
  save: vi.fn(),
  error: undefined as string | undefined,
  scope: undefined as unknown,
  decided: vi.fn(),
}));
vi.mock('@/hooks/schemas/useAssistantSchemaSettings', () => ({
  useAssistantSchemaSettings: (_project: string, _workspace: string, conversation: unknown) => {
    hook.scope = conversation;
    return hook;
  },
}));

const card = (
  name: string,
  view: Partial<AssistantSchemaSettingsView> = {},
  settings: Partial<AssistantSchemaSettingsView['settings']> = {}
): AssistantSchemaSettingsView => ({
  settingsId: name,
  revision: 1,
  status: 'pending',
  conversationId: 'chat',
  workspaceRevision: 2,
  schemaHash: 'hash',
  settings: {
    action: 'add_slot',
    nodePath: 'product',
    name,
    definition: { type: 'string', description: 'Where to call' },
    required: true,
    intent: 'Add it',
    ...settings,
  },
  ...view,
});
function Proposals({ blocked }: { blocked?: string }) {
  const schema = useSchemaProposals('p', 'w', '2', hook.decided);
  return <SchemaProposals schema={schema} blocked={blocked} />;
}
const show = (blocked?: string) => render(<Proposals blocked={blocked} />);
const open = (name: RegExp) =>
  fireEvent.click(screen.getByRole('button', { name, expanded: false }));

beforeEach(() => {
  vi.clearAllMocks();
  hook.record = card('phone');
  hook.error = undefined;
  hook.generate.mockImplementation(async (settings, _replace, target) => ({
    ...target,
    settings,
    status: 'applied',
  }));
  hook.save.mockImplementation(async (_settings, target) => ({ ...target, status: 'cancelled' }));
});

it('opens a proposed change to read and shows its inputs only after Edit', () => {
  show();
  expect(screen.getByRole('region', { name: 'Schema changes' })).toHaveTextContent(
    'Proposed in your chat. Nothing is applied yet.'
  );
  expect(hook.scope).toBeNull();
  expect(screen.queryByText('Where to call')).toBeNull();
  open(/Phone/);
  expect(screen.getByText('Where to call')).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Edit product/phone' }));
  expect(screen.getByRole('textbox', { name: 'Name product/phone' })).toHaveValue('phone');
  fireEvent.change(screen.getByRole('combobox', { name: 'Type product/phone' }), {
    target: { value: 'integer' },
  });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Required' }));
  // The row says what the person will apply, and nothing is saved until they press the button.
  expect(screen.getByText('Whole number · Optional · Where to call')).toBeVisible();
  expect(hook.generate).not.toHaveBeenCalled();
  expect(hook.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Apply product/phone to draft' }));
  expect(hook.generate.mock.calls[0][0]).toMatchObject({
    name: 'phone',
    definition: { type: 'integer', description: 'Where to call' },
    required: false,
  });
});

it('applies or declines only when the person presses the button', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Apply product/phone to draft' }));
  await waitFor(() =>
    expect(hook.generate).toHaveBeenCalledWith(hook.record!.settings, false, hook.record)
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Decline product/phone' }));
  await waitFor(() => expect(hook.save).toHaveBeenCalledWith(null, hook.record));
  // Either one gives the draft a new version, so the page reads it again.
  await waitFor(() => expect(hook.decided).toHaveBeenCalledTimes(2));
});

it('keeps an applied change in the list and drops a declined one', () => {
  hook.record = card('phone', { status: 'applied' });
  const applied = show();
  const list = screen.getByRole('region', { name: 'Schema changes' });
  expect(list).toHaveTextContent('Applied to the draft.');
  expect(within(list).queryByRole('button', { name: /Apply|Decline/ })).toBeNull();
  applied.unmount();
  hook.record = card('phone', { status: 'cancelled' });
  expect(show().container).toBeEmptyDOMElement();
});

it('keeps the order that several changes need, and applies them all in that order', async () => {
  const section = card(
    'contact',
    {},
    { action: 'add_node', nodePath: '', definition: { slots: {} } }
  );
  const mail = card('mail', { status: 'queued' }, { nodePath: 'contact' });
  const applied = { ...section, status: 'applied' as const };
  hook.record = { ...section, cards: [section, mail] };
  hook.generate
    .mockResolvedValueOnce({ ...applied, cards: [applied, mail] })
    .mockResolvedValueOnce({
      ...mail,
      status: 'applied',
      cards: [applied, { ...mail, status: 'applied' }],
    });
  show();
  const rows = within(screen.getByRole('list', { name: 'Proposed schema changes' }));
  expect(rows.getByText('After contact')).toBeVisible();
  expect(rows.queryByRole('button', { name: 'Apply contact/mail to draft' })).toBeNull();
  expect(rows.getByRole('button', { name: 'Decline contact and 1 more' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Apply all 2 to draft' }));
  await waitFor(() => expect(hook.generate).toHaveBeenCalledTimes(2));
  expect(hook.generate.mock.calls.map(([{ name }]) => name)).toEqual(['contact', 'mail']);
});

it('asks before it replaces changes the person made', async () => {
  hook.record = card('phone', { studioConflict: true });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Apply product/phone to draft' }));
  const question = await screen.findByRole('dialog', {
    name: 'Replace your other schema changes?',
  });
  expect(hook.generate).not.toHaveBeenCalled();
  fireEvent.click(within(question).getByRole('button', { name: 'Replace them and apply' }));
  await waitFor(() =>
    expect(hook.generate).toHaveBeenCalledWith(hook.record!.settings, true, hook.record)
  );
});

it('says which draft values a removal takes with it, and lets a rename keep or clear them', () => {
  const preserve = [
    { kind: 'move' as const, from: 'candidate/product/phone', to: 'candidate/product/mobile' },
  ];
  const clear = [{ kind: 'remove' as const, path: 'candidate/product/phone' }];
  hook.record = card(
    'phone',
    { currentDefinition: { type: 'string' } },
    { action: 'remove_slot', definition: {}, contentMigration: clear }
  );
  const first = show();
  open(/Phone/);
  expect(screen.getByText('This also removes 1 value from the draft.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  first.unmount();

  hook.record = card(
    'phone',
    { renameMappings: { preserve, clear } },
    {
      action: 'rename_slot',
      newName: 'mobile',
      definition: {},
      renameContentMode: 'preserve',
      contentMigration: preserve,
    }
  );
  show();
  open(/Mobile/);
  expect(
    screen.getByText('1 value in the draft keeps the content under the new name.')
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Edit product/phone' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Clear the values' }));
  fireEvent.click(screen.getByRole('button', { name: 'Apply product/phone to draft' }));
  expect(hook.generate).toHaveBeenCalledWith(
    { ...hook.record.settings, renameContentMode: 'clear', contentMigration: clear },
    false,
    hook.record
  );
});

it('waits for the edits a person has not saved, and explains a proposal that is out of date', async () => {
  const waiting = show('Save or discard your own edits first.');
  expect(screen.getByText('Save or discard your own edits first.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Apply product/phone to draft' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline product/phone' })).toBeDisabled();
  waiting.unmount();

  hook.generate.mockRejectedValue(Object.assign(new Error('409'), { code: 'CONFLICT' }));
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Apply product/phone to draft' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The draft changed after the chat proposed this.'
  );
  expect(screen.getByRole('button', { name: 'Decline product/phone' })).toBeEnabled();
});

it('shows nothing when no chat proposed a change', () => {
  hook.record = null;
  expect(show().container).toBeEmptyDOMElement();
});
