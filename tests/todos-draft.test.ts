import { describe, expect, it } from 'vitest';
import type { TodoTask } from '../src/data/types';
import { canAdvanceTodoDraft } from '../src/widgets/todos/draft';
const base: TodoTask = {
  id: 'task',
  listId: 'work',
  title: 'Original',
  description: 'Private input',
  dueDate: null,
  completed: false,
  revision: 0,
  createdAt: 1,
  updatedAt: 1,
};
describe('draft safety around immediate todo actions', () => {
  it('allows the editor to adopt flag-only revisions without touching unsaved local fields', () => {
    expect(
      canAdvanceTodoDraft(base, {
        ...base,
        completed: true,
        important: true,
        myDayDate: '2026-12-04',
        revision: 3,
      }),
    ).toBe(true);
    expect(canAdvanceTodoDraft(base, { ...base, steps: [] })).toBe(true);
  });
  it.each([
    { title: 'Other page title' },
    { description: 'Other notes' },
    { dueDate: '2027-01-01' },
    { listId: 'personal' },
    { id: 'other' },
    { steps: [{ id: 'step', title: 'Step', completed: false }] },
  ])('requires a visible conflict when persisted editor content changed: %j', (patch) => {
    expect(canAdvanceTodoDraft(base, { ...base, ...patch, revision: 1 })).toBe(false);
  });
  it('does not mistake another page completing a step for a flag-only change', () => {
    const withSteps = { ...base, steps: [{ id: 'step', title: 'Read', completed: false }] };
    expect(
      canAdvanceTodoDraft(withSteps, {
        ...withSteps,
        steps: [{ id: 'step', title: 'Read', completed: true }],
        revision: 1,
      }),
    ).toBe(false);
  });
});
