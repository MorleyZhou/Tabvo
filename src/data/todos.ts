import type { NewTodoTask, TodoTaskPatch, TodoStep } from './types';

export const TODO_LIMITS = Object.freeze({
  lists: 128,
  tasks: 10_000,
  steps: 100,
  bytes: 4 * 1024 * 1024,
});

export function parseTodoSteps(value: unknown): TodoStep[] {
  if (!Array.isArray(value) || value.length > TODO_LIMITS.steps)
    throw new Error('每项待办最多 100 个步骤。');
  const ids = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('步骤内容无效。');
    const step = item as Record<string, unknown>;
    if (
      Object.keys(step).length !== 3 ||
      Object.keys(step).some((key) => !['id', 'title', 'completed'].includes(key)) ||
      typeof step.id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(step.id) ||
      ids.has(step.id) ||
      typeof step.completed !== 'boolean'
    )
      throw new Error('步骤内容无效。');
    ids.add(step.id);
    return { id: step.id, title: cleanTodoTitle(step.title), completed: step.completed };
  });
}

export function cleanTodoTitle(value: unknown, maxLength = 500): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.trim().length > maxLength ||
    /[\r\n]/.test(value)
  )
    throw new Error(`请输入 1–${maxLength} 个字符的标题。`);
  return value.trim();
}

export function parseTodoDueDate(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value))
    throw new Error('请选择有效的截止日期。');
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
    throw new Error('请选择有效的截止日期。');
  return value;
}

export function parseTodoTaskInput(value: unknown, partial: false): Required<NewTodoTask>;
export function parseTodoTaskInput(value: unknown, partial: true): TodoTaskPatch;
export function parseTodoTaskInput(value: unknown, partial: boolean): TodoTaskPatch {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('待办内容无效。');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).some(
      (key) =>
        !['title', 'description', 'dueDate', 'important', 'myDayDate', 'steps'].includes(key),
    )
  )
    throw new Error('待办包含不支持的字段。');
  const result: TodoTaskPatch = {};
  if (!partial || Object.hasOwn(input, 'title')) result.title = cleanTodoTitle(input.title);
  if (!partial || Object.hasOwn(input, 'description')) {
    const description = Object.hasOwn(input, 'description') ? input.description : '';
    if (typeof description !== 'string' || description.length > 10_000)
      throw new Error('待办备注最多 10000 个字符。');
    result.description = description;
  }
  if (!partial || Object.hasOwn(input, 'dueDate'))
    result.dueDate = parseTodoDueDate(Object.hasOwn(input, 'dueDate') ? input.dueDate : null);
  if (!partial || Object.hasOwn(input, 'important')) {
    const important = Object.hasOwn(input, 'important') ? input.important : false;
    if (typeof important !== 'boolean') throw new Error('重要标记无效。');
    result.important = important;
  }
  if (!partial || Object.hasOwn(input, 'myDayDate'))
    result.myDayDate = parseTodoDueDate(Object.hasOwn(input, 'myDayDate') ? input.myDayDate : null);
  if (!partial || Object.hasOwn(input, 'steps'))
    result.steps = parseTodoSteps(Object.hasOwn(input, 'steps') ? input.steps : []);
  return result;
}
