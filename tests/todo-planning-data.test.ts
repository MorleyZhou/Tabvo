import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type { TodoStep } from '../src/data/types';

const repositories: TabvoRepository[] = [];
function open(name = `tabvo-task-planning-${crypto.randomUUID()}`) {
  const value = new TabvoRepository({ databaseName: name, broadcast: false });
  repositories.push(value);
  return value;
}
afterEach(async () => {
  await Promise.all(repositories.splice(0).map((value) => value.close()));
});
describe('local task planning fields', () => {
  it('keeps My Day independent of due dates and preserves steps when the parent is completed', async () => {
    const repository = open();
    const list = await repository.createTodoList('Tasks');
    const task = await repository.createTodoTask(list.id, {
      title: 'Write',
      dueDate: '2026-12-04',
    });
    expect(task).toMatchObject({ important: false, myDayDate: null, steps: [] });
    const planned = await repository.setTodoTaskMyDay(task.id, '2026-12-05');
    expect(planned).toMatchObject({ myDayDate: '2026-12-05', dueDate: '2026-12-04' });
    const steps: TodoStep[] = [
      { id: 'outline', title: 'Outline', completed: true },
      { id: 'draft', title: 'Draft', completed: false },
    ];
    const edited = await repository.updateTodoTask(
      task.id,
      { steps, important: true },
      planned.revision,
    );
    const completed = await repository.setTodoTaskCompleted(task.id, true);
    expect(completed).toMatchObject({
      steps,
      important: true,
      myDayDate: '2026-12-05',
      dueDate: '2026-12-04',
      completed: true,
    });
    expect(completed.revision).toBe(edited.revision + 1);
    await expect(
      repository.updateTodoTask(task.id, { steps: [] }, edited.revision),
    ).rejects.toMatchObject({ code: 'TODO_REVISION' });
    expect((await repository.readSnapshot()).todoTasks[0]).toEqual(completed);
    const cleared = await repository.setTodoTaskMyDay(task.id, null);
    expect(cleared.dueDate).toBe('2026-12-04');
    expect(cleared.myDayDate).toBeNull();
  });
  it('merges independent flag changes and moving across pages without losing any fields', async () => {
    const name = `tabvo-planning-concurrent-${crypto.randomUUID()}`;
    const first = open(name),
      second = open(name);
    const one = await first.createTodoList('One'),
      two = await first.createTodoList('Two');
    const task = await first.createTodoTask(one.id, {
      title: 'Keep text',
      description: 'Keep description',
      steps: [{ id: 'a', title: 'Step A', completed: false }],
    });
    await Promise.all([
      first.setTodoTaskImportant(task.id, true),
      second.setTodoTaskMyDay(task.id, '2026-12-04'),
      first.setTodoTaskCompleted(task.id, true),
      second.moveTodoTask(task.id, two.id),
    ]);
    const latest = (await first.readSnapshot()).todoTasks[0]!;
    expect(latest).toMatchObject({
      listId: two.id,
      title: task.title,
      description: task.description,
      steps: task.steps,
      important: true,
      myDayDate: '2026-12-04',
      completed: true,
      revision: 4,
    });
    expect(await first.setTodoTaskImportant(task.id, true)).toEqual(latest);
    expect(await second.moveTodoTask(task.id, two.id)).toEqual(latest);
    await first.deleteTodoList(one.id);
    expect((await second.readSnapshot()).todoTasks).toEqual([latest]);
    await first.close();
    await second.close();
    expect((await open(name).readSnapshot()).todoTasks).toEqual([latest]);
  });
  it.each([
    { important: 'yes' },
    { myDayDate: '2027-02-29' },
    { steps: [{ id: 'a', title: '', completed: false }] },
    {
      steps: [
        { id: 'a', title: 'A', completed: false },
        { id: 'a', title: 'B', completed: true },
      ],
    },
    {
      steps: Array.from({ length: 101 }, (_, i) => ({
        id: `step-${i}`,
        title: 'Step',
        completed: false,
      })),
    },
    { steps: [{ id: 'a', title: 'A', completed: false, source: 'extra' }] },
  ])('rejects invalid planning fields atomically', async (patch) => {
    const value = open();
    const list = await value.createTodoList('Tasks');
    const task = await value.createTodoTask(list.id, { title: 'Kept' });
    const before = await value.readSnapshot();
    await expect(value.updateTodoTask(task.id, patch as never, task.revision)).rejects.toThrow();
    expect(await value.readSnapshot()).toEqual(before);
  });
  it('refuses invalid dates and missing destination lists without moving or resetting a task', async () => {
    const value = open();
    const list = await value.createTodoList('Tasks');
    const task = await value.createTodoTask(list.id, { title: 'Kept' });
    const before = await value.readSnapshot();
    await expect(value.setTodoTaskMyDay(task.id, '2026-04-31')).rejects.toThrow();
    await expect(value.moveTodoTask(task.id, 'missing')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await value.readSnapshot()).toEqual(before);
  });
});
