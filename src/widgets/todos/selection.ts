import { effectiveTodoView, type TodosConfig, type TodoView } from './config';
export type SmartTodoView = Exclude<TodoView, 'list'>;
export const SMART_TODO_VIEWS: readonly SmartTodoView[] = [
  'my-day',
  'important',
  'planned',
  'all',
  'completed',
];
export type TodoSelection =
  { kind: 'view'; view: SmartTodoView } | { kind: 'list'; listId: string };
export function readTodoSelection(id: string | undefined): TodoSelection | null {
  if (id?.startsWith('view-') && SMART_TODO_VIEWS.includes(id.slice(5) as SmartTodoView))
    return { kind: 'view', view: id.slice(5) as SmartTodoView };
  if (id?.startsWith('list-') && /^[A-Za-z0-9_-]{1,95}$/.test(id.slice(5)))
    return { kind: 'list', listId: id.slice(5) };
  return null;
}
export function todoSelectionId(selection: TodoSelection): string {
  return selection.kind === 'list' ? `list-${selection.listId}` : `view-${selection.view}`;
}
export function defaultTodoSelection(config: Readonly<TodosConfig>): TodoSelection {
  const view = effectiveTodoView(config);
  return view === 'list' && config.listId
    ? { kind: 'list', listId: config.listId }
    : { kind: 'view', view: view === 'list' ? 'all' : view };
}
/** Navigation changes presentation, while a source instance's list remains a hard boundary. */
export function todoSelectionScope(
  config: Readonly<TodosConfig>,
  selection: TodoSelection,
): TodosConfig | null {
  if (selection.kind === 'list' && config.listId !== null && selection.listId !== config.listId)
    return null;
  return {
    ...config,
    listId: selection.kind === 'list' ? selection.listId : config.listId,
    view: selection.kind === 'list' ? 'list' : selection.view,
    filter: selection.kind === 'view' && selection.view === 'completed' ? 'completed' : 'active',
  };
}
export function todoViewTitle(view: TodoView, language: 'zh-CN' | 'en'): string {
  const labels = {
    'my-day': ['我的一天', 'My Day'],
    important: ['重要', 'Important'],
    planned: ['计划内', 'Planned'],
    all: ['全部', 'All'],
    completed: ['已完成', 'Completed'],
    list: ['清单', 'List'],
  };
  return labels[view][language === 'en' ? 1 : 0]!;
}
