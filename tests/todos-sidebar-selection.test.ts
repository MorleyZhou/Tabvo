import { describe, expect, it, vi } from 'vitest';
import type { TodosConfig } from '../src/widgets/todos/config';
import { TodoSidebarSelectionGate } from '../src/widgets/todos/view';

vi.mock('../src/ui/store', () => ({
  act: vi.fn(),
  notice: vi.fn(),
  repository: {},
  useTabvo: vi.fn(),
  useT: vi.fn(),
  translate: (zh: string) => zh,
}));
vi.mock('../src/widget-system/react', () => ({ useComponents: vi.fn() }));
vi.mock('../src/widgets/todos/navigation', () => ({
  openTodosWorkspace: vi.fn(),
  cancelPendingTodosNavigation: vi.fn(),
}));

const base: TodosConfig = { listId: null, filter: 'active', view: 'my-day', sort: 'due-date' };
const activation = {
  base,
  sourceInstanceId: 'todos-one',
  token: 'link-one',
  requested: 'view-my-day',
};

describe('to-do sidebar dialog navigation ownership', () => {
  it('allows an accepted write to select its list only while the same activation remains current', () => {
    const gate = new TodoSidebarSelectionGate();
    gate.observe(activation);
    const savedDialog = gate.capture();
    gate.observe({ ...activation, base: { ...base } });
    expect(gate.isCurrent(savedDialog)).toBe(true);
    gate.invalidate(); // A successful current dialog consumes its navigation ownership.
    expect(gate.isCurrent(savedDialog)).toBe(false);
  });

  it.each([
    { requested: 'view-important' },
    { requested: 'task-another' },
    { sourceInstanceId: 'todos-two' },
    { sourceInstanceId: undefined },
    { token: 'link-two' },
    { base: { ...base, listId: 'list-two' } },
    { base: { ...base, view: 'all' as const } },
    { base: { ...base, filter: 'completed' as const } },
    { base: { ...base, sort: 'created' as const } },
  ])('retires old save/delete navigation after context changes: %j', (change) => {
    const gate = new TodoSidebarSelectionGate();
    gate.observe(activation);
    const pendingDialog = gate.capture();
    gate.observe({ ...activation, ...change });
    expect(gate.isCurrent(pendingDialog)).toBe(false);
    const currentDialog = gate.capture();
    expect(gate.isCurrent(currentDialog)).toBe(true);
  });

  it('does not revive a pending dialog after navigating away and back to the same requested view', () => {
    const gate = new TodoSidebarSelectionGate();
    gate.observe(activation);
    const oldDialog = gate.capture();
    gate.observe({ ...activation, requested: 'view-planned' });
    gate.observe(activation);
    expect(gate.isCurrent(oldDialog)).toBe(false);
  });

  it('retires dialog navigation immediately on local choose, before the new route returns', () => {
    const gate = new TodoSidebarSelectionGate();
    gate.observe(activation);
    const pendingDialog = gate.capture();
    gate.invalidate();
    // Re-rendering before the runtime navigation reply must not restore an old ticket.
    gate.observe(activation);
    expect(gate.isCurrent(pendingDialog)).toBe(false);
    const currentDialog = gate.capture();
    expect(gate.isCurrent(currentDialog)).toBe(true);
  });
});
