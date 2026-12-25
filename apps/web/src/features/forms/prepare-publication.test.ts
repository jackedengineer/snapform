import { expect, it, vi } from 'vitest';
import { newBlankDefinition, newBlock } from './new-form';
import {
  preparePublication,
  publishingIssues,
  publishStatus,
  publishLabel,
  opensShare,
  publishReason,
} from './prepare-publication';

function question(type: Parameters<typeof newBlock>[0], label: string) {
  const block = newBlock(type);
  return 'label' in block ? { ...block, label } : block;
}
function draft() {
  const definition = { ...newBlankDefinition(), title: 'Synthetic enquiry' };
  definition.pages[0].blocks.push(question('email', 'Where can we reach you?'));
  return definition;
}
it('waits for the last edit to save before reading the publish revision', async () => {
  const definition = draft();
  let saved = {
    definition: { ...definition, title: 'Old title' },
    revision: 1,
  };
  const flush = async () => {
    saved = { definition, revision: 2 };
  };
  expect(await preparePublication(definition, flush, async () => saved)).toBe(
    2,
  );
});
it('refuses an older saved definition after a failed or incomplete save', async () => {
  const definition = draft();
  await expect(
    preparePublication(
      definition,
      async () => {},
      async () => ({
        definition: { ...definition, title: 'Old title' },
        revision: 1,
      }),
    ),
  ).rejects.toThrow('Save these changes');
});
it('blocks invalid definitions before attempting publication preparation', async () => {
  const flush = vi.fn();
  const read = vi.fn();
  const definition = draft();
  await expect(
    preparePublication({ ...definition, title: '' }, flush, read),
  ).rejects.toThrow();
  expect(flush).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
  // The plan gate for file questions is the server's: the browser lacks the plan.
  definition.pages[0].blocks.push(question('file', 'Brief'));
  expect(publishingIssues(definition)).toEqual([]);
});
it('names the question, rule or ending behind each publishing issue', () => {
  const definition = draft();
  expect(publishingIssues(definition)).toEqual([]);
  const blank = newBlock('short-text');
  const file = question('file', 'Upload your brief');
  definition.pages.push({
    id: crypto.randomUUID(),
    title: '',
    blocks: [newBlock('help'), blank, file],
  });
  definition.endings[0].title = '';
  expect(publishingIssues({ ...definition, title: '' })).toEqual([
    {
      message: 'Question 2 (Short answer): Add a label to this question.',
      targetId: blank.id,
    },
    { message: 'Add a form title.', targetId: undefined },
    {
      message: 'Ending 1: Add an ending title.',
      targetId: definition.endings[0].id,
    },
  ]);
  expect(file.type).toBe('file');
});
it('names the rule and both questions when a move breaks a rule’s order', () => {
  const definition = draft();
  const shown = question('short-text', 'Company name');
  definition.pages[0].blocks.unshift(shown);
  const rule = {
    id: crypto.randomUUID(),
    priority: 0,
    condition: {
      op: 'answered' as const,
      fieldId: definition.pages[0].blocks[1].id,
    },
    action: { type: 'show' as const, fieldId: shown.id },
  };
  expect(publishingIssues({ ...definition, rules: [rule] })).toEqual([
    {
      message:
        'Rule 1 shows “Company name”, which now comes before “Where can we reach you?”. Pick a later question.',
      targetId: rule.id,
    },
  ]);
});
it('derives the header status from the saved publication and local edits', () => {
  const live = {
    publicId: crypto.randomUUID(),
    versionId: crypto.randomUUID(),
    number: 2,
    sourceRevision: 7,
    active: true,
    updatedAt: '2026-11-12T09:30:00.000Z',
  };
  expect(publishStatus(null, 1, false)).toBe('draft');
  expect(publishStatus(live, 7, false)).toBe('live');
  expect(publishStatus(live, 8, false)).toBe('changes');
  expect(publishStatus(live, 7, true)).toBe('changes');
  expect(publishStatus({ ...live, active: false }, 7, false)).toBe('stopped');
});
it('says Publishing while a publish is in flight and Retry only after a failure', () => {
  expect(publishLabel('draft', 'idle')).toBe('Publish');
  expect(publishLabel('stopped', 'idle')).toBe('Publish');
  expect(publishLabel('changes', 'idle')).toBe('Publish');
  // Nothing is left to publish, so the button offers the link instead.
  expect(publishLabel('live', 'idle')).toBe('Share');
  for (const status of ['draft', 'changes', 'stopped'] as const) {
    expect(publishLabel(status, 'running')).toBe('Publishing…');
    expect(publishLabel(status, 'failed')).toBe('Retry publishing');
  }
});
it('explains why Publish is unavailable with a count of what to fix', () => {
  expect(publishReason(0, 'saved')).toBe('');
  expect(publishReason(1, 'saved')).toBe('1 thing to fix before publishing.');
  expect(publishReason(3, 'saving')).toBe('3 things to fix before publishing.');
  expect(publishReason(2, 'conflict')).toBe(
    'Review the edit conflict before publishing.',
  );
  expect(publishReason(0, 'blocked')).toBe(
    'Saving is paused. Review the message below.',
  );
});

it('opens the share panel when the form is live or needs fixing, and publishes otherwise', () => {
  expect(opensShare('live', 'idle', '')).toBe(true);
  expect(
    opensShare('draft', 'idle', '2 things to fix before publishing.'),
  ).toBe(true);
  expect(opensShare('draft', 'idle', '')).toBe(false);
  expect(opensShare('changes', 'idle', '')).toBe(false);
  expect(opensShare('stopped', 'idle', '')).toBe(false);
  // A prepared publish is retried as it was, whatever has changed since.
  expect(
    opensShare('draft', 'failed', '1 thing to fix before publishing.'),
  ).toBe(false);
});
