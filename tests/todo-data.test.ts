import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { TabvoRepository } from '../src/data/repository';
import type { EncryptedRecord } from '../src/data/crypto';

const openRepositories: TabvoRepository[] = [];
function repository(databaseName = `tabvo-todos-${crypto.randomUUID()}`) {
  const value = new TabvoRepository({ databaseName, broadcast: false });
  openRepositories.push(value);
  return value;
}
afterEach(async () => {
  await Promise.all(openRepositories.splice(0).map((value) => value.close()));
});

describe('encrypted todo lists and tasks', () => {
  it('starts empty, preserves rich task fields on reopen and never stores plaintext business records', async () => {
    const name = `tabvo-todos-${crypto.randomUUID()}`;
    const first = repository(name);
    expect(await first.readSnapshot()).toMatchObject({ todoLists: [], todoTasks: [] });
    const list = await first.createTodoList(' 工作清单 ');
    const task = await first.createTodoTask(list.id, {
      title: ' 完成设计 ',
      description: '只在设备上保存的备注',
      dueDate: '2028-02-29',
    });
    expect(task).toMatchObject({
      title: '完成设计',
      listId: list.id,
      completed: false,
      revision: 0,
    });
    await first.close();
    const second = repository(name);
    expect((await second.readSnapshot()).todoTasks).toEqual([task]);
    const updated = await second.updateTodoTask(task.id, { description: '修改后的备注' }, 0);
    expect(updated).toMatchObject({ title: task.title, description: '修改后的备注', revision: 1 });
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(name);
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    const rows = await new Promise<EncryptedRecord[]>((resolve, reject) => {
      const reading = db.transaction('records').objectStore('records').getAll();
      reading.onsuccess = () => resolve(reading.result);
      reading.onerror = () => reject(reading.error);
    });
    db.close();
    const business = rows.filter((row) => row.namespace.startsWith('todo_'));
    expect(business).toHaveLength(2);
    for (const row of business) {
      expect(row.ciphertext.byteLength).toBeGreaterThan(0);
      expect(row).not.toHaveProperty('title');
      expect(row).not.toHaveProperty('description');
      expect(JSON.stringify(row)).not.toContain('修改后的备注');
      expect(JSON.stringify(row)).not.toContain('工作清单');
    }
  });

  it('merges concurrent completion into the newest text and rejects a stale editor without changing data', async () => {
    const name = `tabvo-todos-${crypto.randomUUID()}`;
    const first = repository(name);
    const second = repository(name);
    const list = await first.createTodoList('Work');
    const task = await first.createTodoTask(list.id, { title: 'Original' });
    const [edited, completed] = await Promise.allSettled([
      first.updateTodoTask(task.id, { title: 'Latest title' }, 0),
      second.setTodoTaskCompleted(task.id, true),
    ]);
    expect(completed.status).toBe('fulfilled');
    const latest = (await second.readSnapshot()).todoTasks[0]!;
    if (edited.status === 'fulfilled') {
      expect(latest).toMatchObject({ title: 'Latest title', completed: true, revision: 2 });
    } else {
      // Winning completion must cause an explicit conflict, never silently lose either edit.
      expect(edited.reason).toMatchObject({ code: 'TODO_REVISION' });
      expect(latest).toMatchObject({ title: 'Original', completed: true, revision: 1 });
    }
    await expect(
      first.updateTodoTask(task.id, { title: 'Stale overwrite' }, 0),
    ).rejects.toMatchObject({ code: 'TODO_REVISION' });
    expect((await first.readSnapshot()).todoTasks).toEqual([latest]);
    expect(await first.setTodoTaskCompleted(task.id, true)).toEqual(latest);
  });

  it('keeps independent concurrent additions and deletes only the chosen list with its tasks', async () => {
    const name = `tabvo-todos-${crypto.randomUUID()}`;
    const first = repository(name);
    const second = repository(name);
    const one = await first.createTodoList('One');
    const two = await first.createTodoList('Two');
    const tasks = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        (i % 2 ? first : second).createTodoTask(i % 2 ? one.id : two.id, { title: `Task ${i}` }),
      ),
    );
    expect((await first.readSnapshot()).todoTasks).toHaveLength(6);
    const beforeDelete = await first.readSnapshot();
    await first.deleteTodoList(one.id);
    const remaining = await second.readSnapshot();
    expect(remaining.todoLists).toEqual(
      beforeDelete.todoLists.filter((list) => list.id === two.id),
    );
    expect(new Set(remaining.todoTasks.map((task) => task.id))).toEqual(
      new Set(tasks.filter((task) => task.listId === two.id).map((task) => task.id)),
    );
    await expect(first.createTodoTask(one.id, { title: 'Orphan' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect((await first.readSnapshot()).todoTasks).toEqual(remaining.todoTasks);
  });

  it('requires the current revision after a completion and leaves the draft version recoverable to the caller', async () => {
    const value = repository();
    const list = await value.createTodoList('Tasks');
    const task = await value.createTodoTask(list.id, { title: 'Before', dueDate: '2026-12-04' });
    const checked = await value.setTodoTaskCompleted(task.id, true);
    await expect(
      value.updateTodoTask(task.id, { title: 'Outdated' }, task.revision),
    ).rejects.toMatchObject({ code: 'TODO_REVISION' });
    const saved = await value.updateTodoTask(
      task.id,
      { title: 'After', dueDate: null },
      checked.revision,
    );
    expect(saved).toMatchObject({ title: 'After', completed: true, dueDate: null, revision: 2 });
    await value.deleteTodoTask(task.id);
    expect((await value.readSnapshot()).todoTasks).toEqual([]);
  });

  it.each([
    { title: '' },
    { title: 'x\ny' },
    { title: 'x'.repeat(501) },
    { title: 'Valid', description: 'x'.repeat(10_001) },
    { title: 'Valid', dueDate: '2027-02-29' },
    { title: 'Valid', dueDate: '0000-01-01' },
    { title: 'Valid', dueDate: '2026-04-31' },
    { title: 'Valid', completed: true },
  ])('rejects malformed task input without adding a record: %j', async (input) => {
    const value = repository();
    const list = await value.createTodoList('Tasks');
    const before = await value.readSnapshot();
    await expect(value.createTodoTask(list.id, input)).rejects.toThrow();
    expect(await value.readSnapshot()).toEqual(before);
  });

  it('keeps unrelated notes through list changes and enforces list title validation', async () => {
    const value = repository();
    const note = await value.createNote({ title: 'Note', body: 'Kept' });
    const list = await value.createTodoList('Tasks');
    await expect(value.updateTodoList(list.id, ' ')).rejects.toThrow();
    await value.updateTodoList(list.id, 'Renamed');
    await value.deleteTodoList(list.id);
    expect((await value.readSnapshot()).notes).toEqual([note]);
  });
});
