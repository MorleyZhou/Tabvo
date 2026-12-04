import { beforeEach, describe, expect, it, vi } from 'vitest';
const data = vi.hoisted(() => ({ read: vi.fn(), subscribe: vi.fn(), stop: vi.fn() }));
vi.mock('../src/data', () => ({
  repository: { readSnapshot: data.read, subscribe: data.subscribe },
}));
import { todosProjection } from '../src/widgets/todos/projection';
import { todosConfig } from '../src/widgets/todos/config';

const task = (id: string, listId: string, completed: boolean) => ({
  id,
  listId,
  completed,
  title: id,
  description: 'private full description',
  dueDate: '2027-01-02',
  revision: 3,
  createdAt: 1,
  updatedAt: 2,
});
const snapshot = {
  todoLists: [{ id: 'work' }, { id: 'personal' }],
  todoTasks: [
    task('work-open', 'work', false),
    task('work-done', 'work', true),
    task('personal', 'personal', false),
  ],
};
beforeEach(() => {
  vi.clearAllMocks();
  data.read.mockResolvedValue(snapshot);
  data.subscribe.mockReturnValue(data.stop);
});

describe('todo sidebar DTO projection', () => {
  it('reads only the live scope and omits description, revision and full task payloads', async () => {
    const result = await todosProjection.read(
      { listId: 'work', filter: 'active' },
      new AbortController().signal,
    );
    expect(result.items).toEqual([
      {
        id: 'work-open',
        listId: 'work',
        completed: false,
        title: 'work-open',
        dueDate: '2027-01-02',
        updatedAt: 2,
        important: false,
        myDayDate: null,
        stepCount: 0,
        completedStepCount: 0,
      },
    ]);
    expect(result.items[0]).not.toHaveProperty('description');
    expect(result.items[0]).not.toHaveProperty('revision');
    expect(
      (
        await todosProjection.read(
          { listId: null, filter: 'completed' },
          new AbortController().signal,
        )
      ).items.map((item) => item.id),
    ).toEqual(['work-done']);
  });
  it('refuses missing list scopes instead of widening to all tasks', async () => {
    await expect(
      todosProjection.read({ listId: 'deleted', filter: 'all' }, new AbortController().signal),
    ).rejects.toThrow('删除');
  });
  it('projects only flags and step counts, keeping step text and descriptions private to details', async () => {
    const rich = {
      ...task('rich', 'work', false),
      important: true,
      myDayDate: '2026-12-04',
      steps: [
        { id: 'one', title: 'Private step one', completed: true },
        { id: 'two', title: 'Private step two', completed: false },
      ],
    };
    data.read.mockResolvedValue({ ...snapshot, todoTasks: [rich] });
    const result = await todosProjection.read(
      { listId: 'work', filter: 'active', view: 'important' },
      new AbortController().signal,
    );
    expect(result.items[0]).toMatchObject({
      id: 'rich',
      important: true,
      myDayDate: '2026-12-04',
      stepCount: 2,
      completedStepCount: 1,
    });
    expect(result.items[0]).not.toHaveProperty('steps');
    expect(JSON.stringify(result.items)).not.toContain('Private step');
    expect(JSON.stringify(result.items)).not.toContain('private full description');
  });
  it('rejects cancelled reads before access and after a delayed snapshot resolves', async () => {
    const cancelled = new AbortController();
    cancelled.abort();
    await expect(
      todosProjection.read({ listId: null, filter: 'all' }, cancelled.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(data.read).not.toHaveBeenCalled();
    let resolve!: (value: typeof snapshot) => void;
    data.read.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const controller = new AbortController();
    const pending = todosProjection.read({ listId: null, filter: 'all' }, controller.signal);
    controller.abort();
    resolve(snapshot);
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('returns the real unsubscribe and validates source instances', () => {
    const changed = vi.fn();
    expect(todosProjection.subscribe({ listId: null, filter: 'active' }, changed)).toBe(data.stop);
    expect(data.subscribe).toHaveBeenCalledWith(changed);
    expect(() =>
      todosProjection.createScope({
        instanceId: 'x',
        componentType: 'notes',
        sizeId: '2x2',
        configVersion: 1,
        revision: 0,
        config: todosConfig.createDefault(),
      }),
    ).toThrow();
  });
});
