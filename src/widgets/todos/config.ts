import type { WidgetInstance, WidgetSize, WidgetText } from '../../widget-system/contract';
import { localToday } from './dates';

export const TODOS_TYPE = 'todos';
export const TODOS_VIEW_ID = 'todos';
export const TODOS_PROJECTION_ID = 'todos.list';
export const todosTitle = { 'zh-CN': '待办清单', en: 'To-do lists' } as const satisfies WidgetText;
export const todosSizes = [
  { id: 'compact', columns: 1, rows: 1 },
  { id: '1x1', columns: 2, rows: 2 },
  { id: '2x1', columns: 4, rows: 2 },
  { id: '2x2', columns: 4, rows: 4 },
] as const satisfies readonly [WidgetSize, ...WidgetSize[]];

export interface TodosConfig {
  listId: string | null;
  filter: 'active' | 'all' | 'completed';
  view?: TodoView;
  sort?: TodoSort;
}
export const TODO_VIEWS = ['my-day', 'important', 'planned', 'all', 'completed', 'list'] as const;
export type TodoView = (typeof TODO_VIEWS)[number];
export type TodoSort = 'due-date' | 'created' | 'title' | 'important';
export const TODO_SORTS: readonly TodoSort[] = ['due-date', 'created', 'title', 'important'];
export function effectiveTodoView(config: Readonly<TodosConfig>): TodoView {
  return (
    config.view ?? (config.listId ? 'list' : config.filter === 'completed' ? 'completed' : 'all')
  );
}
const itemId = /^[A-Za-z0-9_-]{1,100}$/;
const instanceId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function parseTodosConfig(value: unknown): TodosConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('待办清单组件配置无效。');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some((key) => !['listId', 'filter', 'view', 'sort'].includes(key)) ||
    (input.listId !== null && (typeof input.listId !== 'string' || !itemId.test(input.listId))) ||
    !['active', 'all', 'completed'].includes(input.filter as string) ||
    (input.view !== undefined && !TODO_VIEWS.includes(input.view as TodoView)) ||
    (input.sort !== undefined && !TODO_SORTS.includes(input.sort as TodoSort))
  )
    throw new Error('待办清单组件配置无效。');
  const legacy = {
    listId: input.listId as string | null,
    filter: input.filter as TodosConfig['filter'],
  };
  return {
    ...legacy,
    view: (input.view as TodoView | undefined) ?? effectiveTodoView(legacy),
    sort: (input.sort as TodoSort | undefined) ?? 'due-date',
  };
}
export const todosConfig = {
  version: 1,
  createDefault: (): TodosConfig => ({
    listId: null,
    filter: 'active',
    view: 'my-day',
    sort: 'due-date',
  }),
  parse: parseTodosConfig,
} as const;

export function selectTodoTasks<
  Task extends {
    readonly id: string;
    readonly listId: string;
    readonly completed: boolean;
    readonly dueDate: string | null;
    readonly updatedAt: number;
    readonly createdAt?: number;
    readonly title?: string;
    readonly important?: boolean;
    readonly myDayDate?: string | null;
  },
>(tasks: readonly Task[], config: Readonly<TodosConfig>, today = localToday()): Task[] {
  const view = effectiveTodoView(config);
  return tasks
    .filter(
      (task) =>
        (config.listId === null || task.listId === config.listId) &&
        (view === 'my-day'
          ? task.myDayDate === today
          : view === 'important'
            ? task.important === true
            : view === 'planned'
              ? !!task.dueDate && !task.completed
              : view === 'completed'
                ? task.completed
                : true) &&
        (view === 'completed' ||
          config.filter === 'all' ||
          task.completed === (config.filter === 'completed')),
    )
    .sort(
      (a, b) =>
        Number(a.completed) - Number(b.completed) ||
        (config.sort === 'title'
          ? (a.title ?? '').localeCompare(b.title ?? '')
          : config.sort === 'created'
            ? (b.createdAt ?? b.updatedAt) - (a.createdAt ?? a.updatedAt)
            : config.sort === 'important'
              ? Number(!!b.important) - Number(!!a.important)
              : (a.dueDate ?? '9999-99-99').localeCompare(b.dueDate ?? '9999-99-99')) ||
        b.updatedAt - a.updatedAt ||
        a.id.localeCompare(b.id),
    );
}

export type TodosSidebarSource =
  | { status: 'global'; config: TodosConfig }
  | { status: 'bound'; sourceInstanceId: string; selectedItemId?: string; config: TodosConfig }
  | { status: 'invalid'; reason: 'route' | 'missing' | 'config' | 'list' };

export function resolveTodosSidebarSource(
  params: Readonly<Record<string, unknown>>,
  instances: readonly WidgetInstance[] | undefined,
  lists?: readonly { readonly id: string }[],
): TodosSidebarSource {
  if (!Object.hasOwn(params, 'widget'))
    return { status: 'global', config: todosConfig.createDefault() };
  const raw = params.widget;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { status: 'invalid', reason: 'route' };
  const route = raw as Record<string, unknown>;
  if (
    route.version !== 1 ||
    typeof route.sourceInstanceId !== 'string' ||
    !instanceId.test(route.sourceInstanceId) ||
    (route.selectedItemId !== undefined &&
      (typeof route.selectedItemId !== 'string' || !itemId.test(route.selectedItemId))) ||
    Object.keys(route).some(
      (key) => !['version', 'sourceInstanceId', 'selectedItemId'].includes(key),
    )
  )
    return { status: 'invalid', reason: 'route' };
  const source = instances?.find((entry) => entry.instanceId === route.sourceInstanceId);
  if (!source || source.componentType !== TODOS_TYPE)
    return { status: 'invalid', reason: 'missing' };
  if (
    source.configVersion !== todosConfig.version ||
    !todosSizes.some((size) => size.id === source.sizeId)
  )
    return { status: 'invalid', reason: 'config' };
  try {
    const config = parseTodosConfig(source.config);
    if (config.listId && lists && !lists.some((list) => list.id === config.listId))
      return { status: 'invalid', reason: 'list' };
    return {
      status: 'bound',
      config,
      sourceInstanceId: source.instanceId,
      ...(typeof route.selectedItemId === 'string' ? { selectedItemId: route.selectedItemId } : {}),
    };
  } catch {
    return { status: 'invalid', reason: 'config' };
  }
}
