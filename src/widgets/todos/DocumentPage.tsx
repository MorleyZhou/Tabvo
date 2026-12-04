import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import {
  CalendarDays,
  Check,
  ListChecks,
  PanelLeft,
  Plus,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Textarea } from '../../components/ui/textarea';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Empty } from '../../ui/primitives';
import { act, notice, repository, useTabvo, useT } from '../../ui/store';
import type { TodoList, TodoTask } from '../../data/types';
import type { ComponentDocumentProps } from '../../widget-system/contract';
import { buildWorkspaceHash, readWorkspaceRoute } from '../../platform/workspace';
import {
  effectiveTodoView,
  resolveTodosSidebarSource,
  selectTodoTasks,
  type TodosConfig,
} from './config';
import { navigateTodos, openTodosSidebar } from './navigation';
import { QuickAdd, TodoRow } from './shared';
import {
  defaultTodoSelection,
  readTodoSelection,
  todoSelectionId,
  todoSelectionScope,
  todoViewTitle,
  type TodoSelection,
} from './selection';
import { plannedGroup } from './dates';
import { useTodoToday } from './useToday';
import { canAdvanceTodoDraft } from './draft';
import { DeleteDialog } from './dialogs';
import './styles.css';

export function DocumentPage({ route }: ComponentDocumentProps) {
  const { snapshot } = useTabvo(),
    t = useT(),
    today = useTodoToday();
  const source = resolveTodosSidebarSource(
    route.sidebarLink?.sourceInstanceId
      ? { widget: { version: 1, sourceInstanceId: route.sidebarLink.sourceInstanceId } }
      : {},
    snapshot?.settings.workbench?.instances,
    snapshot?.todoLists,
  );
  const base = source.status === 'invalid' ? null : source.config;
  const rawId = route.kind === 'component' ? route.itemId : undefined;
  const selected = readTodoSelection(rawId);
  const taskId = selected ? undefined : rawId;
  const creating = route.kind === 'new-component';
  const contextKey = `${route.sidebarLink?.sourceInstanceId ?? 'global'}:${route.sidebarLink?.token ?? 'unlinked'}`;
  const [draftSerial, setDraftSerial] = useState(0);
  const newScope = useRef<{ context: string; selection: TodoSelection } | null>(null);
  const lastSelection = useRef<{ context: string; selection: TodoSelection } | null>(null);
  if (selected) lastSelection.current = { context: contextKey, selection: selected };
  const cache = useRef<TodoTask | null>(null);
  const [accepted, setAccepted] = useState<TodoTask | null>(null);
  const acceptedOnSnapshot = useRef(snapshot);
  useEffect(() => {
    if (accepted && snapshot !== acceptedOnSnapshot.current) setAccepted(null);
  }, [accepted, snapshot]);
  const shown = useRef<string | null>(null);
  const [deletion, setDeletion] = useState<{
    sequence: number;
    task: TodoTask;
    open: boolean;
  } | null>(null);
  const serial = useRef(0);
  const current = snapshot?.todoTasks.find((task) => task.id === taskId);
  const candidates = [
    current,
    accepted?.id === taskId ? accepted : null,
    cache.current?.id === taskId ? cache.current : null,
  ]
    .filter((task): task is TodoTask => !!task)
    .sort((a, b) => b.revision - a.revision);
  const task = candidates[0];
  if (task) cache.current = task;
  const selection =
    selected ??
    (creating && newScope.current?.context === contextKey
      ? newScope.current.selection
      : lastSelection.current?.context === contextKey
        ? lastSelection.current.selection
        : base
          ? defaultTodoSelection(base)
          : null);
  const scope = base && selection ? todoSelectionScope(base, selection) : null;
  const missingList =
    !!scope?.listId && !snapshot?.todoLists.some((list) => list.id === scope.listId);
  const unavailable =
    !base ||
    !scope ||
    missingList ||
    (creating && (snapshot?.todoLists.length ?? 0) === 0) ||
    (!!task && base.listId !== null && task.listId !== base.listId);
  const formKey = `${contextKey}:${taskId ?? `new:${draftSerial}`}`;
  if (!unavailable && ((taskId && task) || (creating && snapshot?.todoLists.length)))
    shown.current = formKey;
  const retained = unavailable && shown.current === formKey;
  const view = scope ? effectiveTodoView(scope) : 'all';
  const title =
    selection?.kind === 'list'
      ? (snapshot?.todoLists.find((list) => list.id === selection.listId)?.title ??
        t('清单已删除', 'List deleted'))
      : todoViewTitle(view, snapshot?.settings.language ?? 'zh-CN');
  const routeCurrent = () =>
    buildWorkspaceHash(readWorkspaceRoute(window.location.hash)) === buildWorkspaceHash(route);
  function accept(result: TodoTask) {
    if (!routeCurrent()) return;
    cache.current = result;
    acceptedOnSnapshot.current = snapshot;
    setAccepted(result);
    if (creating) navigateTodos(result.id, route.sidebarLink);
  }
  function back() {
    navigateTodos(
      todoSelectionId(selection ?? { kind: 'view', view: 'my-day' }),
      route.sidebarLink,
    );
  }
  function start() {
    if (!selection) return;
    newScope.current = { context: contextKey, selection };
    setDraftSerial((value) => value + 1);
    navigateTodos(undefined, route.sidebarLink);
  }
  if (!snapshot) return null;
  const lists = snapshot.todoLists;
  const allowed = lists.filter((list) => base?.listId === null || list.id === base?.listId);
  const values =
    !unavailable && scope
      ? selectTodoTasks(
          snapshot.todoTasks,
          { ...scope, filter: view === 'completed' ? 'completed' : 'all' },
          today,
        )
      : [];
  const active = values.filter((item) => !item.completed),
    completed = values.filter((item) => item.completed);
  const rows = (items: readonly TodoTask[]) =>
    items.map((entry) => (
      <TodoRow
        key={entry.id}
        task={entry}
        today={today}
        language={snapshot.settings.language}
        reportError={notice}
        open={() => navigateTodos(entry.id, route.sidebarLink)}
      />
    ));
  return (
    <section className="todos-document" aria-label={t('待办工作台', 'To-do workspace')}>
      <header className="todos-document-header">
        <div>
          <h1>
            <ListChecks size={22} aria-hidden="true" />
            {taskId || creating ? t('任务详情', 'Task details') : title}
          </h1>
          <p>
            {taskId
              ? lists.find((list) => list.id === task?.listId)?.title
              : t('在扩展侧栏切换视图和清单。', 'Switch views and lists in the extension sidebar.')}
          </p>
        </div>
        <div className="todos-document-actions">
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              act(
                openTodosSidebar(selected ? todoSelectionId(selected) : taskId, route.sidebarLink),
              )
            }
          >
            <PanelLeft size={16} aria-hidden="true" />
            {t('清单与视图', 'Lists & views')}
          </Button>
          {!taskId && !creating && !unavailable && lists.length > 0 && (
            <Button type="button" onClick={start}>
              <Plus size={15} aria-hidden="true" />
              {t('新建任务', 'New task')}
            </Button>
          )}
        </div>
      </header>
      <main className="todos-main">
        {retained && (
          <p className="todos-error" role="alert">
            {t(
              '来源范围已更改或清单已删除。输入仍保留供复制，暂时无法保存。',
              'The source changed or its list was deleted. Your input is kept for copying; saving is unavailable.',
            )}
          </p>
        )}
        {(taskId && task && (!unavailable || retained)) ||
        (creating && ((allowed.length > 0 && !unavailable) || retained)) ? (
          <TaskEditor
            key={formKey}
            task={taskId ? task : undefined}
            lists={creating ? allowed : lists}
            initialListId={scope?.listId ?? null}
            initialView={view}
            today={today}
            deleted={!!taskId && !current && accepted?.id !== taskId}
            unavailable={unavailable}
            onSaved={accept}
            onImmediate={accept}
            onCancel={back}
            onMoved={(result) => {
              if (!routeCurrent()) return;
              accept(result);
              navigateTodos(result.id, { token: crypto.randomUUID() });
            }}
            onDelete={
              task ? () => setDeletion({ sequence: ++serial.current, task, open: true }) : undefined
            }
          />
        ) : unavailable ? (
          <Empty title={t('此来源或清单不可用', 'This source or list is unavailable')} />
        ) : taskId ? (
          <Empty title={t('此任务已不存在', 'This task no longer exists')} />
        ) : creating ? (
          <Empty title={t('请先在侧栏创建一份清单', 'Create a list in the sidebar first')} />
        ) : (
          <>
            <div className="todos-content-heading">
              <h2>{title}</h2>
              <span>{active.length || completed.length}</span>
            </div>
            {view === 'completed'
              ? rows(completed)
              : view === 'planned'
                ? (['overdue', 'today', 'later'] as const).map((group) => {
                    const tasks = active.filter(
                      (item) => plannedGroup(item.dueDate, today) === group,
                    );
                    return tasks.length ? (
                      <section key={group} className="todos-planned-group">
                        <h3>
                          {group === 'overdue'
                            ? t('逾期', 'Overdue')
                            : group === 'today'
                              ? t('今天', 'Today')
                              : t('稍后', 'Later')}
                        </h3>
                        {rows(tasks)}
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
            {!values.length && (
              <p className="todos-empty">
                {view === 'my-day'
                  ? t('为今天挑选几件重要的事。', 'Choose a few things to focus on today.')
                  : t('这里还没有任务。', 'No tasks here yet.')}
              </p>
            )}
            {view !== 'completed' && allowed.length > 0 && (
              <QuickAdd
                key={`${contextKey}:${selected ? todoSelectionId(selected) : 'default'}`}
                lists={allowed}
                listId={scope?.listId ?? null}
                view={view}
                today={today}
              />
            )}
          </>
        )}
      </main>
      {deletion && (
        <DeleteDialog
          key={deletion.sequence}
          target={{ kind: 'task', id: deletion.task.id, title: deletion.task.title }}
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
            if (routeCurrent() && taskId === deletion.task.id) back();
          }}
        />
      )}
    </section>
  );
}

const draftValues = (
  task: TodoTask | undefined,
  listId: string | null,
  view: string,
  today: string,
) => ({
  listId: task?.listId ?? listId ?? '',
  title: task?.title ?? '',
  description: task?.description ?? '',
  dueDate: task ? (task.dueDate ?? '') : view === 'planned' ? today : '',
  important: task?.important ?? view === 'important',
  myDay: task ? task.myDayDate === today : view === 'my-day',
  steps: (task?.steps ?? []).map((step) => ({ ...step })),
});
export function TaskEditor({
  task,
  lists,
  initialListId,
  initialView,
  today,
  deleted = false,
  unavailable = false,
  onSaved,
  onImmediate,
  onCancel,
  onMoved,
  onDelete,
}: {
  task?: TodoTask;
  lists: readonly TodoList[];
  initialListId: string | null;
  initialView: string;
  today: string;
  deleted?: boolean;
  unavailable?: boolean;
  onSaved: (task: TodoTask) => void;
  onImmediate: (task: TodoTask) => void;
  onCancel: () => void;
  onMoved: (task: TodoTask) => void;
  onDelete?: () => void;
}) {
  const t = useT(),
    id = useId();
  const [initial] = useState(() => draftValues(task, initialListId, initialView, today));
  const baseline = useRef(task),
    revision = useRef(task?.revision ?? 0),
    alive = useRef(true),
    pending = useRef(false);
  const [error, setError] = useState(''),
    [instantBusy, setInstantBusy] = useState(false),
    [stepTitle, setStepTitle] = useState(''),
    [moveTo, setMoveTo] = useState('');
  const [, redraw] = useState(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      if (deleted || unavailable || pending.current) return;
      setError('');
      try {
        const content = {
          title: value.title.trim(),
          description: value.description,
          dueDate: value.dueDate || null,
          steps: stepTitle.trim()
            ? [
                ...value.steps,
                { id: crypto.randomUUID(), title: stepTitle.trim(), completed: false },
              ]
            : value.steps,
        };
        const result = task
          ? await repository.updateTodoTask(task.id, content, revision.current)
          : await repository.createTodoTask(value.listId, {
              ...content,
              important: value.important,
              myDayDate: value.myDay ? today : null,
            });
        if (!alive.current) return;
        revision.current = result.revision;
        baseline.current = result;
        form.reset(draftValues(result, result.listId, initialView, today));
        setStepTitle('');
        onSaved(result);
      } catch (failure) {
        if (alive.current)
          setError(
            failure &&
              typeof failure === 'object' &&
              'code' in failure &&
              failure.code === 'TODO_REVISION'
              ? t(
                  '任务已在其他页面更新。输入已保留，请先处理下方版本冲突。',
                  'This task changed elsewhere. Your input is kept; resolve the version conflict below.',
                )
              : failure instanceof Error
                ? failure.message
                : String(failure),
          );
      }
    },
  });
  const changed = !!task && task.revision > revision.current;
  const readOnly = deleted || unavailable;
  async function flag(operation: () => Promise<TodoTask>) {
    if (!task || readOnly || pending.current || form.state.isSubmitting) return;
    pending.current = true;
    setInstantBusy(true);
    setError('');
    try {
      const result = await operation();
      if (!alive.current) return;
      if (baseline.current && canAdvanceTodoDraft(baseline.current, result)) {
        revision.current = result.revision;
        baseline.current = result;
      } else
        setError(
          t(
            '状态已更新，但其他页面也修改了正文；你的输入仍保留。',
            'The status changed, but another page also edited the task. Your input is kept.',
          ),
        );
      onImmediate(result);
    } catch (failure) {
      if (alive.current) setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      pending.current = false;
      if (alive.current) setInstantBusy(false);
    }
  }
  return (
    <form
      className="todos-task-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting && !pending.current) void form.handleSubmit();
      }}
    >
      {deleted && (
        <p className="todos-error" role="alert">
          {t(
            '任务已删除，输入保留供复制。',
            'This task was deleted. Your input is kept for copying.',
          )}
        </p>
      )}
      {changed && !deleted && (
        <div className="todos-conflict" role="status">
          <p>
            {t(
              '其他页面更新了任务，当前输入未被覆盖。',
              'Another page updated this task. Your input has not been overwritten.',
            )}
          </p>
          <div>
            {baseline.current && canAdvanceTodoDraft(baseline.current, task!) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={readOnly || instantBusy || form.state.isSubmitting}
                onClick={() => {
                  revision.current = task!.revision;
                  baseline.current = task;
                  setError('');
                  redraw((value) => value + 1);
                }}
              >
                {t('保留输入，同步最新状态', 'Keep input and sync status')}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={readOnly || instantBusy || form.state.isSubmitting}
              onClick={() => {
                revision.current = task!.revision;
                baseline.current = task;
                form.reset(draftValues(task, task!.listId, initialView, today));
                setStepTitle('');
                setError('');
              }}
            >
              {t('放弃输入，读取最新', 'Discard input and reload')}
            </Button>
          </div>
        </div>
      )}
      <form.Subscribe
        selector={(state) =>
          [state.isSubmitting, state.isDirty, state.values.important, state.values.myDay] as const
        }
      >
        {([saving, dirty, draftImportant, draftMyDay]) => {
          const busy = saving || instantBusy;
          return (
            <>
              <div className="todos-detail-flags">
                <Checkbox
                  checked={task?.completed ?? false}
                  className="todos-completion"
                  disabled={!task || busy || readOnly}
                  aria-label={t('完成任务', 'Complete task')}
                  onCheckedChange={(done) => {
                    void flag(() => repository.setTodoTaskCompleted(task!.id, done === true));
                  }}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={task ? task.myDayDate === today : draftMyDay}
                  disabled={busy || readOnly}
                  onClick={() => {
                    if (task)
                      void flag(() =>
                        repository.setTodoTaskMyDay(
                          task.id,
                          task.myDayDate === today ? null : today,
                        ),
                      );
                    else form.setFieldValue('myDay', !draftMyDay);
                  }}
                >
                  <Sun size={15} aria-hidden="true" />
                  {t('我的一天', 'My Day')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={task ? !!task.important : draftImportant}
                  disabled={busy || readOnly}
                  onClick={() => {
                    if (task)
                      void flag(() => repository.setTodoTaskImportant(task.id, !task.important));
                    else form.setFieldValue('important', !draftImportant);
                  }}
                >
                  <Star
                    size={15}
                    fill={(task ? task.important : draftImportant) ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  {t('重要', 'Important')}
                </Button>
              </div>
              <form.Field
                name="title"
                validators={{
                  onChange: ({ value }) =>
                    !value.trim() || value.length > 500 || /[\r\n]/.test(value)
                      ? t(
                          '请输入 1–500 字符的单行标题。',
                          'Enter a single-line title with 1–500 characters.',
                        )
                      : undefined,
                }}
              >
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-title`}>{t('任务', 'Task')}</Label>
                    <Input
                      id={`${id}-title`}
                      className="todos-detail-title"
                      value={field.state.value}
                      readOnly={readOnly}
                      disabled={busy}
                      maxLength={500}
                      onChange={(event) => field.handleChange(event.target.value)}
                      onBlur={field.handleBlur}
                      aria-invalid={field.state.meta.errors.length > 0}
                    />
                    {!!field.state.meta.errors.length && (
                      <p className="todos-error">{field.state.meta.errors.join(' ')}</p>
                    )}
                  </div>
                )}
              </form.Field>
              {!task && (
                <form.Field
                  name="listId"
                  validators={{
                    onChange: ({ value }) =>
                      !lists.some((list) => list.id === value)
                        ? t('请选择清单。', 'Choose a list.')
                        : undefined,
                  }}
                >
                  {(field) => (
                    <div className="field">
                      <Label htmlFor={`${id}-list`}>{t('所属清单', 'List')}</Label>
                      <NativeSelect
                        className="w-full"
                        id={`${id}-list`}
                        value={field.state.value}
                        disabled={busy || readOnly}
                        onChange={(event) => field.handleChange(event.target.value)}
                      >
                        <NativeSelectOption value="">
                          {t('选择清单', 'Choose a list')}
                        </NativeSelectOption>
                        {lists.map((list) => (
                          <NativeSelectOption key={list.id} value={list.id}>
                            {list.title}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  )}
                </form.Field>
              )}
              <form.Field name="steps">
                {(field) => (
                  <section className="todos-steps" aria-label={t('子步骤', 'Steps')}>
                    {field.state.value.map((step, index) => (
                      <div className="todos-step" key={step.id}>
                        <Checkbox
                          checked={step.completed}
                          disabled={busy || readOnly}
                          aria-label={t(
                            `完成步骤「${step.title}」`,
                            `Complete step “${step.title}”`,
                          )}
                          onCheckedChange={(checked) =>
                            field.handleChange(
                              field.state.value.map((value) =>
                                value.id === step.id
                                  ? { ...value, completed: checked === true }
                                  : value,
                              ),
                            )
                          }
                        />
                        <Input
                          value={step.title}
                          maxLength={500}
                          readOnly={readOnly}
                          disabled={busy}
                          aria-label={t(`步骤 ${index + 1}`, `Step ${index + 1}`)}
                          onChange={(event) =>
                            field.handleChange(
                              field.state.value.map((value) =>
                                value.id === step.id
                                  ? { ...value, title: event.target.value }
                                  : value,
                              ),
                            )
                          }
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('删除步骤', 'Remove step')}
                          disabled={busy || readOnly}
                          onClick={() =>
                            field.handleChange(
                              field.state.value.filter((value) => value.id !== step.id),
                            )
                          }
                        >
                          <X size={13} />
                        </Button>
                      </div>
                    ))}
                    <div className="todos-step">
                      <Input
                        value={stepTitle}
                        maxLength={500}
                        readOnly={readOnly}
                        disabled={busy || field.state.value.length >= 100}
                        placeholder={t('添加步骤…', 'Add a step…')}
                        aria-label={t('新步骤', 'New step')}
                        onChange={(event) => setStepTitle(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            if (
                              !busy &&
                              !readOnly &&
                              stepTitle.trim() &&
                              field.state.value.length < 100
                            ) {
                              field.handleChange([
                                ...field.state.value,
                                {
                                  id: crypto.randomUUID(),
                                  title: stepTitle.trim(),
                                  completed: false,
                                },
                              ]);
                              setStepTitle('');
                            }
                          }
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('添加步骤', 'Add step')}
                        disabled={
                          busy || readOnly || !stepTitle.trim() || field.state.value.length >= 100
                        }
                        onClick={() => {
                          field.handleChange([
                            ...field.state.value,
                            { id: crypto.randomUUID(), title: stepTitle.trim(), completed: false },
                          ]);
                          setStepTitle('');
                        }}
                      >
                        <Plus size={14} />
                      </Button>
                    </div>
                  </section>
                )}
              </form.Field>
              <form.Field name="description">
                {(field) => (
                  <div className="field">
                    <Label htmlFor={`${id}-description`}>{t('备注', 'Notes')}</Label>
                    <Textarea
                      id={`${id}-description`}
                      value={field.state.value}
                      maxLength={10_000}
                      readOnly={readOnly}
                      disabled={busy}
                      placeholder={t('添加备注…', 'Add a note…')}
                      onChange={(event) => field.handleChange(event.target.value)}
                    />
                  </div>
                )}
              </form.Field>
              <details className="todos-detail-options">
                <summary>
                  <CalendarDays size={14} aria-hidden="true" />
                  {t('日期与更多选项', 'Date & more options')}
                </summary>
                <form.Field name="dueDate">
                  {(field) => (
                    <div className="field">
                      <Label htmlFor={`${id}-due`}>{t('截止日期', 'Due date')}</Label>
                      <Input
                        type="date"
                        id={`${id}-due`}
                        value={field.state.value}
                        readOnly={readOnly}
                        disabled={busy}
                        min="0001-01-01"
                        max="9999-12-31"
                        onChange={(event) => field.handleChange(event.target.value)}
                      />
                    </div>
                  )}
                </form.Field>
                {task && (
                  <div className="field">
                    <Label htmlFor={`${id}-move`}>{t('移动到清单', 'Move to list')}</Label>
                    <div className="todos-inline-control">
                      <NativeSelect
                        className="w-full"
                        id={`${id}-move`}
                        value={moveTo}
                        disabled={busy || readOnly || dirty || !!stepTitle || changed}
                        onChange={(event) => setMoveTo(event.target.value)}
                      >
                        <NativeSelectOption value="">
                          {t('选择目标清单', 'Choose destination')}
                        </NativeSelectOption>
                        {lists
                          .filter((list) => list.id !== task.listId)
                          .map((list) => (
                            <NativeSelectOption key={list.id} value={list.id}>
                              {list.title}
                            </NativeSelectOption>
                          ))}
                      </NativeSelect>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          busy ||
                          readOnly ||
                          dirty ||
                          !!stepTitle ||
                          changed ||
                          !lists.some((list) => list.id === moveTo)
                        }
                        onClick={() => {
                          if (
                            pending.current ||
                            form.state.isDirty ||
                            stepTitle ||
                            readOnly ||
                            changed
                          )
                            return;
                          pending.current = true;
                          setInstantBusy(true);
                          void repository
                            .moveTodoTask(task.id, moveTo)
                            .then((result) => {
                              if (alive.current) onMoved(result);
                            })
                            .catch((failure) => {
                              if (alive.current)
                                setError(
                                  failure instanceof Error ? failure.message : String(failure),
                                );
                            })
                            .finally(() => {
                              pending.current = false;
                              if (alive.current) setInstantBusy(false);
                            });
                        }}
                      >
                        {t('移动', 'Move')}
                      </Button>
                    </div>
                    {(dirty || stepTitle) && (
                      <p className="todos-empty">
                        {t(
                          '请先保存或放弃输入，再移动任务。',
                          'Save or discard your input before moving this task.',
                        )}
                      </p>
                    )}
                  </div>
                )}
                {onDelete && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy || readOnly}
                    onClick={onDelete}
                  >
                    <Trash2 size={14} />
                    {t('删除任务', 'Delete task')}
                  </Button>
                )}
              </details>
              {error && (
                <p className="todos-error" role="alert">
                  {error}
                </p>
              )}
              <div className="todos-form-actions">
                <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
                  {dirty || stepTitle
                    ? t('放弃输入并返回', 'Discard input and return')
                    : t('返回列表', 'Back to list')}
                </Button>
                <Button
                  type="submit"
                  disabled={busy || readOnly || changed || (!dirty && !stepTitle.trim())}
                >
                  {saving ? t('保存中…', 'Saving…') : t('保存任务', 'Save task')}
                  <Check size={14} aria-hidden="true" />
                </Button>
              </div>
            </>
          );
        }}
      </form.Subscribe>
    </form>
  );
}
