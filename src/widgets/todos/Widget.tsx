import { ListChecks, Sun } from 'lucide-react';
import { Button } from '../../components/ui/button';
import type { WidgetViewProps } from '../../widget-system/contract';
import { useTabvo, useT } from '../../ui/store';
import { effectiveTodoView, selectTodoTasks, type TodosConfig } from './config';
import { openTodosFromWidget } from './navigation';
import { defaultTodoSelection, todoSelectionId, todoViewTitle } from './selection';
import { useTodoToday } from './useToday';
import { TodoRow } from './shared';
import './styles.css';
export function TodoWidget({ instance, size, ctx }: WidgetViewProps<TodosConfig>) {
  const { snapshot } = useTabvo(),
    t = useT();
  const active = ctx.visibility === 'active' && !ctx.signal.aborted;
  const today = useTodoToday(active, ctx.signal);
  const lists = snapshot?.todoLists ?? [];
  const list = lists.find((list) => list.id === instance.config.listId);
  const missing = instance.config.listId !== null && !list;
  const tasks = missing ? [] : selectTodoTasks(snapshot?.todoTasks ?? [], instance.config, today);
  const view = effectiveTodoView(instance.config);
  const compact = size.id === 'compact';
  const summaryOnly = size.id === '1x1';
  const title = list?.title ?? t('待办清单', 'To-do lists');
  const scopeLabel =
    view === 'list'
      ? instance.config.filter === 'completed'
        ? t('已完成', 'Completed')
        : instance.config.filter === 'all'
          ? t('全部', 'All')
          : t('未完成', 'Open')
      : todoViewTitle(view, ctx.language);
  const unfinishedCount = tasks.filter((task) => !task.completed).length;
  const disabled = ctx.editing || !active;
  const open = () => {
    if (!ctx.editing && ctx.visibility === 'active' && !ctx.signal.aborted)
      void openTodosFromWidget(
        instance.instanceId,
        todoSelectionId(defaultTodoSelection(instance.config)),
      ).catch(ctx.reportError);
  };
  const Icon = view === 'my-day' ? Sun : ListChecks;
  const openTask = (id: string) => {
    if (!ctx.editing && ctx.visibility === 'active' && !ctx.signal.aborted)
      void openTodosFromWidget(instance.instanceId, id).catch(ctx.reportError);
  };
  if (compact) {
    const todayTasks = missing
      ? []
      : selectTodoTasks(
          snapshot?.todoTasks ?? [],
          { ...instance.config, view: 'my-day', filter: 'active' },
          today,
        );
    return (
      <Button
        type="button"
        variant="ghost"
        data-widget-drag-surface
        data-size={size.id}
        className="todos-card todos-today-summary"
        disabled={disabled}
        aria-label={t(
          `今日待办，${todayTasks.length} 项未完成`,
          `Today: ${todayTasks.length} open tasks`,
        )}
        onClick={() => {
          if (!ctx.editing && ctx.visibility === 'active' && !ctx.signal.aborted)
            void openTodosFromWidget(
              instance.instanceId,
              todoSelectionId({ kind: 'view', view: 'my-day' }),
            ).catch(ctx.reportError);
        }}
      >
        <span>{t('今日待办', 'Today’s tasks')}</span>
        <strong>{todayTasks.length}</strong>
      </Button>
    );
  }
  return (
    <section className="todos-card" data-size={size.id} aria-label={title}>
      <header className="todos-card-heading">
        <Button
          type="button"
          variant="ghost"
          data-widget-drag-surface
          className="h-auto min-w-0 flex-1 justify-start gap-1.5 p-0 text-left hover:bg-transparent"
          disabled={disabled}
          onClick={open}
          aria-label={t(
            `打开${title}待办侧栏与工作台`,
            `Open ${title} to-do sidebar and workspace`,
          )}
        >
          <Icon size={15} aria-hidden="true" />
          <strong>{title}</strong>
          {!summaryOnly && (
            <span className="text-[11px] text-muted-foreground">{tasks.length}</span>
          )}
        </Button>
      </header>
      <small className="todos-card-scope" title={scopeLabel}>
        {scopeLabel}
      </small>
      {summaryOnly ? (
        <Button
          type="button"
          variant="ghost"
          data-widget-drag-surface
          className="todos-summary-count"
          onClick={open}
          disabled={disabled}
        >
          <strong>{unfinishedCount}</strong>
          <span>{t('未完成待办', 'open tasks')}</span>
        </Button>
      ) : missing ? (
        <p className="todos-empty">
          {t('来源清单已删除，请重新设置。', 'The list was deleted. Choose another in settings.')}
        </p>
      ) : (
        <div className="todos-card-list">
          {tasks.slice(0, size.id === '2x1' ? 2 : 4).map((task) => (
            <TodoRow
              key={task.id}
              task={task}
              today={today}
              language={ctx.language}
              disabled={disabled}
              signal={ctx.signal}
              open={() => openTask(task.id)}
              reportError={ctx.reportError}
            />
          ))}
          {!tasks.length && (
            <Button
              type="button"
              variant="ghost"
              className="todos-empty h-auto justify-start p-0 text-left whitespace-normal hover:bg-transparent"
              disabled={disabled}
              onClick={open}
            >
              {view === 'my-day'
                ? t('安排今天，从侧栏开始。', 'Plan today from the sidebar.')
                : t('暂时没有任务。', 'No tasks yet.')}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
