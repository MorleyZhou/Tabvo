import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TodoList, TodoTask } from '../src/data/types';
import type { WidgetHostContext, WidgetViewProps } from '../src/widget-system/contract';
import {
  todosConfig,
  todosSizes,
  selectTodoTasks,
  type TodosConfig,
} from '../src/widgets/todos/config';
import { openTodosFromWidget } from '../src/widgets/todos/navigation';
import { readTodoSelection, todoSelectionScope } from '../src/widgets/todos/selection';
import { TodoWidget } from '../src/widgets/todos/Widget';

const state = vi.hoisted(() => ({
  today: '2026-12-04',
  snapshot: { todoLists: [] as TodoList[], todoTasks: [] as TodoTask[] },
}));
vi.mock('../src/ui/store', () => ({
  useTabvo: () => state,
  useT: () => (_zh: string, en: string) => en,
  repository: {
    setTodoTaskCompleted: vi.fn(async () => {}),
    setTodoTaskImportant: vi.fn(async () => {}),
  },
}));
vi.mock('../src/widgets/todos/navigation', () => ({ openTodosFromWidget: vi.fn(async () => {}) }));
vi.mock('../src/widgets/todos/useToday', () => ({ useTodoToday: () => state.today }));

const ctx: WidgetHostContext<TodosConfig> = {
  language: 'en',
  editing: false,
  visibility: 'active',
  signal: new AbortController().signal,
  updateConfig: async () => {},
  requestSize: async () => {},
  openSidebar: async () => {},
  reportError: vi.fn(),
};
function task(id: string, patch: Partial<TodoTask> = {}): TodoTask {
  return {
    id,
    listId: 'work',
    title: 'Task ' + id,
    description: '',
    completed: false,
    dueDate: null,
    important: false,
    myDayDate: '2026-12-04',
    steps: [],
    createdAt: 1,
    updatedAt: 1,
    revision: 0,
    ...patch,
  };
}
function props(
  config: TodosConfig,
  sizeId = 'compact',
  context = ctx,
): WidgetViewProps<TodosConfig> {
  return {
    instance: {
      instanceId: 'todos',
      componentType: 'todos',
      sizeId,
      configVersion: 1,
      revision: 0,
      config,
    },
    size: todosSizes.find((size) => size.id === sizeId)!,
    ctx: context,
  };
}
function render(config: TodosConfig, sizeId = 'compact', context = ctx) {
  return renderToStaticMarkup(createElement(TodoWidget, props(config, sizeId, context)));
}
function entry(config: TodosConfig, context = ctx) {
  return TodoWidget(props(config, 'compact', context)) as ReactElement<{
    onClick(): void;
    disabled: boolean;
  }>;
}
beforeEach(() => {
  vi.clearAllMocks();
  state.today = '2026-12-04';
  state.snapshot.todoLists = [
    { id: 'work', title: 'Work', createdAt: 1, updatedAt: 1 },
    { id: 'other', title: 'Other', createdAt: 1, updatedAt: 1 },
  ];
  state.snapshot.todoTasks = [
    task('today'),
    task('done', { completed: true }),
    task('tomorrow', { myDayDate: '2026-12-05' }),
    task('due-today', { myDayDate: null, dueDate: '2026-12-04' }),
    task('other-list', { listId: 'other' }),
  ];
});

describe('todo card identity and content', () => {
  it.each(todosSizes.filter((size) => size.id !== 'compact').map((size) => size.id))(
    'keeps All subordinate to a stable title in %s',
    (sizeId) => {
      const html = render({ ...todosConfig.createDefault(), view: 'all', filter: 'all' }, sizeId);
      expect(html).toContain('<strong>To-do lists</strong>');
      expect(html).toMatch(/<small[^>]*todos-card-scope[^>]*>All<\/small>/);
      expect(html).not.toContain('<strong>All</strong>');
    },
  );

  it('shows only today’s open count, ignoring old view/filter preferences and due dates', () => {
    const html = render({ ...todosConfig.createDefault(), view: 'completed', filter: 'completed' });
    expect(html).toContain('Today’s tasks');
    expect(html).toContain('aria-label="Today: 2 open tasks"');
    expect(html).toContain('<strong>2</strong>');
    expect(html).not.toContain('Task ');
    expect(html).not.toMatch(/<(input|svg|small)\b|role="checkbox"/);
    expect(html.match(/<button\b/g)).toHaveLength(1);
  });

  it('keeps counting and navigation in the same instance-bound My Day scope', () => {
    const config: TodosConfig = {
      ...todosConfig.createDefault(),
      listId: 'work',
      view: 'all',
      filter: 'all',
    };
    expect(render(config)).toContain('aria-label="Today: 1 open tasks"');
    entry(config).props.onClick();
    expect(openTodosFromWidget).toHaveBeenCalledExactlyOnceWith('todos', 'view-my-day');
    const selectedId = vi.mocked(openTodosFromWidget).mock.calls[0]![1];
    const scope = todoSelectionScope(config, readTodoSelection(selectedId)!);
    expect(scope).toMatchObject({ listId: 'work', view: 'my-day', filter: 'active' });
    expect(
      selectTodoTasks(state.snapshot.todoTasks, scope!, state.today).map((task) => task.id),
    ).toEqual(['today']);
  });

  it('refreshes the date scope without deleting old tasks or broadening a missing source list', () => {
    const config = todosConfig.createDefault();
    const before = structuredClone(state.snapshot.todoTasks);
    state.today = '2026-12-05';
    expect(render(config)).toContain('aria-label="Today: 1 open tasks"');
    expect(render({ ...config, listId: 'deleted' })).toContain('aria-label="Today: 0 open tasks"');
    expect(state.snapshot.todoTasks).toEqual(before);
  });

  it('blocks editing, suspension and abort, including abort between rendering and clicking', () => {
    const config = todosConfig.createDefault();
    const aborted = new AbortController();
    aborted.abort();
    for (const context of [
      { ...ctx, editing: true },
      { ...ctx, visibility: 'suspended' as const },
      { ...ctx, signal: aborted.signal },
    ]) {
      const button = entry(config, context);
      expect(button.props.disabled).toBe(true);
      button.props.onClick();
    }
    const pending = new AbortController();
    const button = entry(config, { ...ctx, signal: pending.signal });
    pending.abort();
    button.props.onClick();
    expect(openTodosFromWidget).not.toHaveBeenCalled();
  });

  it('retains the bound list name and task isolation in expanded cards', () => {
    state.snapshot.todoTasks = [task('outside', { listId: 'other' }), task('inside')];
    const html = render({ ...todosConfig.createDefault(), listId: 'work', view: 'all' }, '2x1');
    expect(html).toContain('<strong>Work</strong>');
    expect(html).toContain('Task inside');
    expect(html).not.toContain('Task outside');
  });
});
