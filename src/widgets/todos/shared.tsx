import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, Plus, Star, Sun } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { useT, repository } from '../../ui/store';
import type { TodoList, TodoTask, TodoStep } from '../../data/types';
import type { TodoView } from './config';
import { localToday } from './dates';
export function todoDueLabel(date: string, language: 'zh-CN' | 'en'): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
  });
}
export type TodoRowTask = Pick<TodoTask, 'id' | 'title' | 'completed' | 'dueDate'> & {
  important?: boolean;
  myDayDate?: string | null;
  steps?: readonly TodoStep[];
  stepCount?: number;
  completedStepCount?: number;
};
export function TodoRow({
  task,
  language,
  disabled = false,
  selected = false,
  open,
  reportError,
  today = localToday(),
  compact = false,
  signal,
}: {
  task: TodoRowTask;
  language: 'zh-CN' | 'en';
  disabled?: boolean;
  selected?: boolean;
  open: () => void;
  reportError: (error: unknown) => void;
  today?: string;
  compact?: boolean;
  signal?: AbortSignal;
}) {
  const t = (zh: string, en: string) => (language === 'en' ? en : zh);
  const pending = useRef(false),
    alive = useRef(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const count = task.stepCount ?? task.steps?.length ?? 0;
  const done = task.completedStepCount ?? task.steps?.filter((step) => step.completed).length ?? 0;
  function run(operation: () => Promise<unknown>) {
    if (disabled || pending.current || !alive.current || signal?.aborted) return;
    pending.current = true;
    setBusy(true);
    void operation()
      .catch((error) => {
        if (alive.current && !signal?.aborted) reportError(error);
      })
      .finally(() => {
        pending.current = false;
        if (alive.current) setBusy(false);
      });
  }
  return (
    <div
      className={`todos-task-row${compact ? ' todos-task-row-compact' : ''}`}
      data-completed={task.completed || undefined}
      data-selected={selected || undefined}
    >
      <Checkbox
        className="todos-completion"
        checked={task.completed}
        disabled={disabled || busy}
        aria-label={
          task.completed
            ? t(`将「${task.title}」标为未完成`, `Mark “${task.title}” incomplete`)
            : t(`完成「${task.title}」`, `Complete “${task.title}”`)
        }
        onCheckedChange={(checked) =>
          run(() => repository.setTodoTaskCompleted(task.id, checked === true))
        }
      />
      <Button
        variant="ghost"
        type="button"
        data-widget-drag-surface
        className="todos-task-title"
        disabled={disabled}
        onClick={() => {
          if (!disabled && alive.current && !signal?.aborted) open();
        }}
        title={compact ? task.title : undefined}
        aria-current={selected ? 'page' : undefined}
      >
        <span className="todos-row-text">
          <span>{task.title}</span>
          {!compact && (
            <small>
              {task.myDayDate === today && (
                <span>
                  <Sun size={11} aria-hidden="true" />
                  {t('我的一天', 'My Day')}
                </span>
              )}
              {task.dueDate && (
                <time
                  dateTime={task.dueDate}
                  data-overdue={(!task.completed && task.dueDate < today) || undefined}
                >
                  <CalendarDays size={11} aria-hidden="true" />
                  {todoDueLabel(task.dueDate, language)}
                </time>
              )}
              {count > 0 && (
                <span>
                  {done}/{count}
                </span>
              )}
            </small>
          )}
        </span>
      </Button>
      {!compact && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="todos-important"
          aria-pressed={!!task.important}
          aria-label={
            task.important
              ? t(`取消「${task.title}」的重要标记`, `Unmark “${task.title}” as important`)
              : t(`将「${task.title}」标为重要`, `Mark “${task.title}” important`)
          }
          disabled={disabled || busy}
          onClick={() => run(() => repository.setTodoTaskImportant(task.id, !task.important))}
        >
          <Star size={15} fill={task.important ? 'currentColor' : 'none'} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
export function QuickAdd({
  lists,
  listId,
  disabled = false,
  view = 'all',
  today = localToday(),
}: {
  lists: readonly TodoList[];
  listId: string | null;
  disabled?: boolean;
  view?: TodoView;
  today?: string;
}) {
  const t = useT(),
    id = useId();
  const [chosen, setChosen] = useState(''),
    [title, setTitle] = useState(''),
    [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const target =
    listId ?? (lists.some((list) => list.id === chosen) ? chosen : (lists[0]?.id ?? ''));
  const destination = lists.find((list) => list.id === target);
  return (
    <form
      className="todos-quick-add"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || pending.current || !destination || !title.trim()) return;
        pending.current = true;
        setBusy(true);
        setError('');
        void repository
          .createTodoTask(target, {
            title: title.trim(),
            ...(view === 'my-day' ? { myDayDate: today } : {}),
            ...(view === 'important' ? { important: true } : {}),
            ...(view === 'planned' ? { dueDate: today } : {}),
          })
          .then(() => {
            if (alive.current) setTitle('');
          })
          .catch((reason) => {
            if (alive.current) setError(reason instanceof Error ? reason.message : String(reason));
          })
          .finally(() => {
            pending.current = false;
            if (alive.current) setBusy(false);
          });
      }}
    >
      <div className="todos-quick-add-row">
        <Input
          id={id}
          aria-label={t('新待办事项', 'New task')}
          placeholder={
            view === 'planned'
              ? t('添加今天到期的任务…', 'Add a task due today…')
              : t('添加任务…', 'Add a task…')
          }
          value={title}
          maxLength={500}
          disabled={disabled || busy || !destination}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Button
          type="submit"
          variant="ghost"
          size="icon-sm"
          aria-label={t('添加任务', 'Add task')}
          disabled={disabled || busy || !destination || !title.trim()}
        >
          <Plus size={16} aria-hidden="true" />
        </Button>
      </div>
      {destination && listId === null && (
        <details className="todos-add-destination">
          <summary>
            {t('添加到：', 'Add to: ')}
            {destination.title}
          </summary>
          <NativeSelect
            className="w-full"
            value={target}
            disabled={disabled || busy}
            aria-label={t('新任务所属清单', 'List for the new task')}
            onChange={(event) => setChosen(event.target.value)}
          >
            {lists.map((list) => (
              <NativeSelectOption key={list.id} value={list.id}>
                {list.title}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </details>
      )}
      {error && (
        <p className="todos-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
