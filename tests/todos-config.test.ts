import { describe, expect, it } from 'vitest';
import { ComponentRegistry } from '../src/widget-system/registry';
import todosModule from '../src/widgets/todos';
import {
  parseTodosConfig,
  resolveTodosSidebarSource,
  selectTodoTasks,
  todosConfig,
} from '../src/widgets/todos/config';
import type { WidgetInstance } from '../src/widget-system/contract';

const instance = (config: unknown): WidgetInstance => ({
  instanceId: 'todos-source',
  componentType: 'todos',
  sizeId: '2x2',
  configVersion: 1,
  revision: 0,
  config,
});
const params = { widget: { version: 1, sourceInstanceId: 'todos-source' } };

describe('todo widget configuration and scope', () => {
  it('offers independent instances without creating a default widget or seeded list', () => {
    const registry = new ComponentRegistry();
    registry.register(todosModule);
    expect(registry.getDefaultWorkbench().instances).toEqual([]);
    const first = todosConfig.createDefault();
    const second = todosConfig.createDefault();
    first.listId = 'personal';
    expect(second).toEqual({ listId: null, filter: 'active', view: 'my-day', sort: 'due-date' });
    const state = {
      revision: 0,
      instances: [instance(first), { ...instance(second), instanceId: 'todos-second' }],
      layout: [
        { instanceId: 'todos-source', x: 0, y: 0, width: 4, height: 4 },
        { instanceId: 'todos-second', x: 4, y: 0, width: 4, height: 4 },
      ],
    };
    expect(registry.validateWorkbench(state).instances).toHaveLength(2);
  });
  it.each([
    null,
    {},
    [],
    { listId: '', filter: 'all' },
    { listId: '../list', filter: 'active' },
    { listId: null, filter: 'unknown' },
    { listId: null, filter: 'active', tasks: [] },
    { listId: null, filter: 'active', view: 'suggested' },
    { listId: null, filter: 'active', sort: 'random' },
  ])('rejects malformed or undeclared config %j', (value) =>
    expect(() => parseTodosConfig(value)).toThrow(),
  );
  it('filters and orders task references without changing input or confusing lists', () => {
    const tasks = [
      { id: 'later', listId: 'work', completed: false, dueDate: '2027-01-02', updatedAt: 2 },
      { id: 'done', listId: 'work', completed: true, dueDate: '2026-01-01', updatedAt: 3 },
      { id: 'early', listId: 'work', completed: false, dueDate: '2027-01-01', updatedAt: 1 },
      { id: 'other', listId: 'personal', completed: false, dueDate: null, updatedAt: 4 },
    ];
    const before = structuredClone(tasks);
    expect(
      selectTodoTasks(tasks, { listId: 'work', filter: 'active' }).map((task) => task.id),
    ).toEqual(['early', 'later']);
    expect(
      selectTodoTasks(tasks, { listId: null, filter: 'completed' }).map((task) => task.id),
    ).toEqual(['done']);
    expect(
      selectTodoTasks(tasks, { listId: 'work', filter: 'all' }).map((task) => task.id),
    ).toEqual(['early', 'later', 'done']);
    expect(tasks).toEqual(before);
  });
  it('uses current source config and makes deleted lists or widgets explicitly unavailable', () => {
    expect(
      resolveTodosSidebarSource(
        params,
        [{ ...instance({ listId: 'work', filter: 'all' }), sizeId: 'compact' }],
        [{ id: 'work' }],
      ),
    ).toMatchObject({
      status: 'bound',
      sourceInstanceId: 'todos-source',
      config: { listId: 'work' },
    });
    expect(resolveTodosSidebarSource({}, [], []).status).toBe('global');
    expect(
      resolveTodosSidebarSource(
        params,
        [instance({ listId: 'work', filter: 'all' })],
        [{ id: 'work' }],
      ),
    ).toMatchObject({ status: 'bound', config: { listId: 'work', filter: 'all' } });
    expect(
      resolveTodosSidebarSource(
        params,
        [instance({ listId: 'personal', filter: 'completed' })],
        [{ id: 'personal' }],
      ),
    ).toMatchObject({ status: 'bound', config: { listId: 'personal', filter: 'completed' } });
    expect(resolveTodosSidebarSource(params, [], [])).toEqual({
      status: 'invalid',
      reason: 'missing',
    });
    expect(
      resolveTodosSidebarSource(params, [instance({ listId: 'gone', filter: 'active' })], []),
    ).toEqual({ status: 'invalid', reason: 'list' });
    expect(
      resolveTodosSidebarSource({ widget: { ...params.widget, tasks: [] } }, [
        instance(todosConfig.createDefault()),
      ]),
    ).toEqual({ status: 'invalid', reason: 'route' });
  });
});
