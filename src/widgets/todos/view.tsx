import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Ellipsis,
  Layers,
  List,
  ListChecks,
  Plus,
  Search,
  Star,
  Sun,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { createReactView, type ViewProps } from '../../host/react-view';
import { Empty } from '../../ui/primitives';
import { act, notice, useTabvo, useT } from '../../ui/store';
import { useComponents } from '../../widget-system/react';
import { useSidebarProjection } from '../../widget-system/useSidebarProjection';
import type { WidgetDocumentSidebarLink } from '../../widget-system/contract';
import type { Snapshot, TodoList } from '../../data/types';
import { readWorkspaceSidebarCommand } from '../../platform/workspace-link';
import {
  TODOS_PROJECTION_ID,
  TODO_SORTS,
  effectiveTodoView,
  resolveTodosSidebarSource,
  selectTodoTasks,
  type TodosConfig,
  type TodoSort,
} from './config';
import type { TodoListItem } from './projection';
import { todosMeta } from './meta';
import { cancelPendingTodosNavigation, openTodosWorkspace } from './navigation';
import { QuickAdd, TodoRow } from './shared';
import {
  defaultTodoSelection,
  readTodoSelection,
  SMART_TODO_VIEWS,
  todoSelectionId,
  todoSelectionScope,
  todoViewTitle,
  type TodoSelection,
} from './selection';
import { plannedGroup } from './dates';
import { useTodoToday } from './useToday';
import { DeleteDialog, ListForm, type DeleteTarget } from './dialogs';
import './styles.css';
const viewIcons = {
  'my-day': Sun,
  important: Star,
  planned: CalendarDays,
  all: Layers,
  completed: CheckCircle2,
};

/** Accepted writes may finish, but their dialogs must not navigate a newer sidebar activation. */
export class TodoSidebarSelectionGate {
  private context: string | undefined;
  private generation = 0;
  observe({
    sourceInstanceId,
    token,
    requested,
    base,
  }: {
    sourceInstanceId?: string;
    token?: string;
    requested?: string;
    base: Readonly<TodosConfig>;
  }): void {
    const context = JSON.stringify([
      sourceInstanceId ?? null,
      token ?? null,
      requested ?? null,
      base.listId,
      effectiveTodoView(base),
      base.filter,
      base.sort ?? 'due-date',
    ]);
    if (context !== this.context) {
      this.context = context;
      this.invalidate();
    }
  }
  invalidate(): void {
    this.generation += 1;
  }
  capture(): number {
    return this.generation;
  }
  isCurrent(ticket: number): boolean {
    return ticket === this.generation;
  }
}

export function TodosSidebar({
  snapshot,
  base,
  requested,
  sourceInstanceId,
  token,
}: {
  snapshot: Snapshot;
  base: TodosConfig;
  requested?: string;
  sourceInstanceId?: string;
  token?: string;
}) {
  const t = useT(),
    registry = useComponents(),
    today = useTodoToday();
  const [selection, setSelection] = useState<TodoSelection>(
    () => readTodoSelection(requested) ?? defaultTodoSelection(base),
  );
  const [query, setQuery] = useState(''),
    [sort, setSort] = useState<TodoSort>(base.sort ?? 'due-date');
  const [listForm, setListForm] = useState<{
    sequence: number;
    activation: number;
    list: TodoList | null;
    open: boolean;
  } | null>(null);
  const [deletion, setDeletion] = useState<{
    sequence: number;
    activation: number;
    target: DeleteTarget;
    open: boolean;
  } | null>(null);
  const serial = useRef(0),
    alive = useRef(true),
    previousDay = useRef(today);
  const selectionGate = useRef(new TodoSidebarSelectionGate());
  selectionGate.current.observe({ sourceInstanceId, token, requested, base });
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      cancelPendingTodosNavigation();
    };
  }, [sourceInstanceId, token]);
  useEffect(() => {
    const next = readTodoSelection(requested);
    if (next) setSelection(next);
  }, [requested]);
  const scope = todoSelectionScope({ ...base, sort }, selection);
  const available =
    scope && (!scope.listId || snapshot.todoLists.some((list) => list.id === scope.listId));
  const projection = useSidebarProjection<TodoListItem>(
    registry,
    TODOS_PROJECTION_ID,
    available && scope
      ? {
          scope: {
            ...scope,
            filter: effectiveTodoView(scope) === 'completed' ? 'completed' : 'all',
          },
        }
      : null,
  );
  useEffect(() => {
    if (previousDay.current !== today) {
      previousDay.current = today;
      projection.retry();
    }
  }, [today]);
  const view = scope ? effectiveTodoView(scope) : 'list';
  const lists = snapshot.todoLists.filter(
    (list) => base.listId === null || list.id === base.listId,
  );
  const title =
    selection.kind === 'list'
      ? (lists.find((list) => list.id === selection.listId)?.title ??
        t('清单已删除', 'List deleted'))
      : todoViewTitle(selection.view, snapshot.settings.language);
  const tasks = projection.items.filter((task) =>
    task.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const active = tasks.filter((task) => !task.completed),
    completed = tasks.filter((task) => task.completed);
  function link(fresh = false): WidgetDocumentSidebarLink {
    return {
      token: !fresh && token ? token : crypto.randomUUID(),
      ...(sourceInstanceId ? { sourceInstanceId } : {}),
    };
  }
  function choose(next: TodoSelection) {
    if (!todoSelectionScope(base, next)) return;
    selectionGate.current.invalidate();
    setSelection(next);
    setQuery('');
    act(openTodosWorkspace(todoSelectionId(next), link()));
  }
  function rows(values: readonly TodoListItem[]) {
    return values.map((task) => (
      <TodoRow
        key={task.id}
        task={task}
        today={today}
        selected={requested === task.id}
        language={snapshot.settings.language}
        reportError={notice}
        open={() => act(openTodosWorkspace(task.id, link()))}
      />
    ));
  }
  return (
    <div className="todos-sidebar">
      <div className="todos-sidebar-search">
        <Search size={15} aria-hidden="true" />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('搜索当前范围', 'Search this view')}
          aria-label={t('搜索待办事项', 'Search tasks')}
        />
      </div>
      <nav className="todos-smart-nav" aria-label={t('智能视图', 'Smart views')}>
        {SMART_TODO_VIEWS.map((name) => {
          const Icon = viewIcons[name],
            count = selectTodoTasks(
              snapshot.todoTasks,
              { ...base, view: name, filter: name === 'completed' ? 'completed' : 'active' },
              today,
            ).length;
          return (
            <Button
              type="button"
              variant="ghost"
              key={name}
              aria-current={
                selection.kind === 'view' && selection.view === name ? 'page' : undefined
              }
              onClick={() => choose({ kind: 'view', view: name })}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{todoViewTitle(name, snapshot.settings.language)}</span>
              <small>{count}</small>
            </Button>
          );
        })}
      </nav>
      <div className="todos-sidebar-section-heading">
        <span>{t('我的清单', 'My lists')}</span>
        {base.listId === null && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('新建清单', 'New list')}
            onClick={() =>
              setListForm({
                sequence: ++serial.current,
                activation: selectionGate.current.capture(),
                list: null,
                open: true,
              })
            }
          >
            <Plus size={15} aria-hidden="true" />
          </Button>
        )}
      </div>
      <nav className="todos-list-nav" aria-label={t('自建清单', 'Custom lists')}>
        {lists.map((list) => (
          <Button
            key={list.id}
            type="button"
            variant="ghost"
            aria-current={
              selection.kind === 'list' && selection.listId === list.id ? 'page' : undefined
            }
            onClick={() => choose({ kind: 'list', listId: list.id })}
          >
            <List size={15} aria-hidden="true" />
            <span>{list.title}</span>
            <small>
              {
                snapshot.todoTasks.filter((task) => task.listId === list.id && !task.completed)
                  .length
              }
            </small>
          </Button>
        ))}
      </nav>
      <section className="todos-sidebar-current" aria-label={title}>
        <header className="todos-sidebar-current-heading">
          <h2>{title}</h2>
          <details className="todos-view-options">
            <summary aria-label={t('当前视图操作', 'View options')}>
              <Ellipsis size={17} />
            </summary>
            <div>
              <label>
                {t('排序', 'Sort')}
                <NativeSelect
                  value={sort}
                  onChange={(event) => setSort(event.target.value as TodoSort)}
                >
                  {TODO_SORTS.map((value) => (
                    <NativeSelectOption value={value} key={value}>
                      {value === 'due-date'
                        ? t('截止日期', 'Due date')
                        : value === 'created'
                          ? t('新建时间', 'Newest first')
                          : value === 'title'
                            ? t('名称', 'Title')
                            : t('重要优先', 'Important first')}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {selection.kind === 'list' && lists.some((list) => list.id === selection.listId) && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() =>
                      setListForm({
                        sequence: ++serial.current,
                        activation: selectionGate.current.capture(),
                        list: lists.find((list) => list.id === selection.listId)!,
                        open: true,
                      })
                    }
                  >
                    {t('重命名清单', 'Rename list')}
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    onClick={() =>
                      setDeletion({
                        sequence: ++serial.current,
                        activation: selectionGate.current.capture(),
                        target: { kind: 'list', id: selection.listId, title },
                        open: true,
                      })
                    }
                  >
                    {t('删除清单', 'Delete list')}
                  </Button>
                </>
              )}
            </div>
          </details>
        </header>
        {!available ? (
          <p className="todos-error">
            {t(
              '此清单不在来源组件的范围内，或已被删除。',
              'This list is outside the source widget or has been deleted.',
            )}
          </p>
        ) : (
          <>
            {view === 'completed'
              ? rows(completed)
              : view === 'planned'
                ? (['overdue', 'today', 'later'] as const).map((group) => {
                    const items = active.filter(
                      (task) => plannedGroup(task.dueDate, today) === group,
                    );
                    return items.length ? (
                      <section key={group} className="todos-planned-group">
                        <h3>
                          {group === 'overdue'
                            ? t('逾期', 'Overdue')
                            : group === 'today'
                              ? t('今天', 'Today')
                              : t('稍后', 'Later')}
                        </h3>
                        {rows(items)}
                      </section>
                    ) : null;
                  })
                : rows(active)}
            {view !== 'completed' && completed.length > 0 && (
              <details className="todos-completed-group">
                <summary>
                  {t('已完成', 'Completed')} · {completed.length}
                </summary>
                {rows(completed)}
              </details>
            )}
            {projection.status === 'loading' && (
              <p className="todos-empty" role="status">
                {t('正在读取…', 'Loading…')}
              </p>
            )}
            {projection.status === 'ready' && !tasks.length && (
              <p className="todos-empty">
                {query
                  ? t('没有匹配的任务。', 'No matching tasks.')
                  : view === 'my-day'
                    ? t('把今天想做的事加入“我的一天”。', 'Add what you want to focus on today.')
                    : t('这里还没有任务。', 'No tasks here yet.')}
              </p>
            )}
            {(projection.status === 'error' || projection.status === 'unavailable') && (
              <Button type="button" variant="ghost" onClick={projection.retry}>
                {t('读取失败，点击重试', 'Could not load. Retry')}
              </Button>
            )}
            {view !== 'completed' && lists.length > 0 && (
              <QuickAdd
                key={todoSelectionId(selection)}
                lists={lists}
                listId={scope!.listId}
                view={view}
                today={today}
              />
            )}
          </>
        )}
      </section>
      {listForm && (
        <ListForm
          key={listForm.sequence}
          list={listForm.list}
          open={listForm.open}
          close={() =>
            setListForm((value) =>
              value?.sequence === listForm.sequence ? { ...value, open: false } : value,
            )
          }
          complete={(open) => {
            if (!open)
              setListForm((value) =>
                value?.sequence === listForm.sequence && !value.open ? null : value,
              );
          }}
          saved={(saved) => {
            if (
              alive.current &&
              serial.current === listForm.sequence &&
              selectionGate.current.isCurrent(listForm.activation)
            ) {
              selectionGate.current.invalidate();
              cancelPendingTodosNavigation();
              setSelection({ kind: 'list', listId: saved.id });
            }
          }}
        />
      )}
      {deletion && (
        <DeleteDialog
          key={deletion.sequence}
          target={deletion.target}
          open={deletion.open}
          close={() =>
            setDeletion((value) =>
              value?.sequence === deletion.sequence ? { ...value, open: false } : value,
            )
          }
          complete={(open) => {
            if (!open)
              setDeletion((value) =>
                value?.sequence === deletion.sequence && !value.open ? null : value,
              );
          }}
          deleted={() => {
            if (
              alive.current &&
              serial.current === deletion.sequence &&
              selectionGate.current.isCurrent(deletion.activation)
            )
              choose(defaultTodoSelection({ ...base, listId: null, view: 'my-day' }));
          }}
        />
      )}
    </div>
  );
}
function Todos({ params }: ViewProps) {
  const { snapshot } = useTabvo(),
    t = useT();
  const [fallbackToken] = useState(() => crypto.randomUUID());
  if (!snapshot) return null;
  const source = resolveTodosSidebarSource(
    params,
    snapshot.settings.workbench?.instances,
    snapshot.todoLists,
  );
  if (source.status === 'invalid')
    return (
      <div className="todos-sidebar">
        <Empty
          icon={<ListChecks size={28} />}
          title={
            source.reason === 'list'
              ? t('此清单已被删除', 'This list was deleted')
              : t('来源组件已失效', 'Source widget unavailable')
          }
        >
          {t('请从组件设置重新选择清单。', 'Choose another list in widget settings.')}
        </Empty>
      </div>
    );
  const command = readWorkspaceSidebarCommand(params);
  const sourceId = source.status === 'bound' ? source.sourceInstanceId : undefined;
  const effectiveToken = command?.token ?? fallbackToken;
  return (
    <TodosSidebar
      key={`${sourceId ?? 'global'}:${effectiveToken}`}
      snapshot={snapshot}
      base={source.config}
      sourceInstanceId={sourceId}
      requested={source.status === 'bound' ? source.selectedItemId : command?.selectedItemId}
      token={effectiveToken}
    />
  );
}
export default createReactView(todosMeta, Todos);
