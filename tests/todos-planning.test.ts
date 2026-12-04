import { describe, expect, it } from 'vitest';
import { parseTodosConfig, selectTodoTasks, type TodosConfig } from '../src/widgets/todos/config';
import { localToday, plannedGroup } from '../src/widgets/todos/dates';
import {
  defaultTodoSelection,
  readTodoSelection,
  todoSelectionId,
  todoSelectionScope,
} from '../src/widgets/todos/selection';
const tasks = [
  {
    id: 'explicit',
    listId: 'work',
    title: 'A',
    completed: false,
    dueDate: '2027-01-01',
    important: true,
    myDayDate: '2026-12-04',
    createdAt: 1,
    updatedAt: 3,
  },
  {
    id: 'due-only',
    listId: 'work',
    title: 'B',
    completed: false,
    dueDate: '2026-12-04',
    createdAt: 2,
    updatedAt: 2,
  },
  {
    id: 'yesterday',
    listId: 'work',
    title: 'C',
    completed: false,
    dueDate: null,
    myDayDate: '2026-12-03',
    createdAt: 3,
    updatedAt: 1,
  },
  {
    id: 'done',
    listId: 'work',
    title: 'D',
    completed: true,
    dueDate: '2026-12-01',
    important: true,
    myDayDate: '2026-12-04',
    createdAt: 4,
    updatedAt: 4,
  },
  {
    id: 'other',
    listId: 'personal',
    title: 'E',
    completed: false,
    dueDate: null,
    important: true,
    myDayDate: '2026-12-04',
    createdAt: 5,
    updatedAt: 5,
  },
];
const config = (
  view: TodosConfig['view'],
  filter: TodosConfig['filter'] = 'active',
): TodosConfig => ({ listId: 'work', filter, view, sort: 'due-date' });
const ids = (value: ReturnType<typeof selectTodoTasks>) => value.map((task) => task.id);
describe('explicit day planning and stable sidebar selections', () => {
  it('keeps My Day independent from due dates and preserves tasks after midnight', () => {
    const before = structuredClone(tasks);
    expect(ids(selectTodoTasks(tasks, config('my-day'), '2026-12-04'))).toEqual(['explicit']);
    expect(ids(selectTodoTasks(tasks, config('my-day'), '2026-12-05'))).toEqual([]);
    expect(tasks).toEqual(before);
    expect(tasks.some((task) => task.id === 'yesterday')).toBe(true);
    expect(ids(selectTodoTasks(tasks, config('my-day', 'completed'), '2026-12-04'))).toEqual([
      'done',
    ]);
  });
  it('separates important, planned and completed while retaining hard list scope', () => {
    expect(ids(selectTodoTasks(tasks, config('important'), '2026-12-04'))).toEqual(['explicit']);
    expect(ids(selectTodoTasks(tasks, config('planned'), '2026-12-04'))).toEqual([
      'due-only',
      'explicit',
    ]);
    expect(ids(selectTodoTasks(tasks, config('completed'), '2026-12-04'))).toEqual(['done']);
    expect(ids(selectTodoTasks(tasks, config('all', 'all'), '2026-12-04'))).not.toContain('other');
  });
  it('supports deterministic title, creation and importance sorting without mutating input', () => {
    expect(ids(selectTodoTasks(tasks, { ...config('all'), sort: 'created' }))).toEqual([
      'yesterday',
      'due-only',
      'explicit',
    ]);
    expect(ids(selectTodoTasks(tasks, { ...config('all'), sort: 'title' }))).toEqual([
      'explicit',
      'due-only',
      'yesterday',
    ]);
    expect(ids(selectTodoTasks(tasks, { ...config('all'), sort: 'important' }))[0]).toBe(
      'explicit',
    );
    const tied = [tasks[0]!, { ...tasks[0]!, id: 'aaa' }];
    expect(ids(selectTodoTasks(tied, config('all')))).toEqual(['aaa', 'explicit']);
  });
  it('upgrades old preferences without reinterpreting a bound list as a global view', () => {
    expect(parseTodosConfig({ listId: 'work', filter: 'all' })).toEqual({
      listId: 'work',
      filter: 'all',
      view: 'list',
      sort: 'due-date',
    });
    expect(parseTodosConfig({ listId: null, filter: 'completed' }).view).toBe('completed');
    expect(defaultTodoSelection({ listId: 'work', filter: 'active' })).toEqual({
      kind: 'list',
      listId: 'work',
    });
  });
  it('uses only stable route IDs and never widens bound lists when switching smart views', () => {
    const bound = config('my-day');
    for (const view of ['my-day', 'important', 'planned', 'all', 'completed'] as const) {
      const selection = { kind: 'view' as const, view };
      expect(readTodoSelection(todoSelectionId(selection))).toEqual(selection);
      expect(todoSelectionScope(bound, selection)?.listId).toBe('work');
    }
    expect(todoSelectionScope(bound, { kind: 'list', listId: 'personal' })).toBeNull();
    expect(readTodoSelection('list-work')).toEqual({ kind: 'list', listId: 'work' });
    expect(readTodoSelection('view-unknown')).toBeNull();
    expect(readTodoSelection('list-../private')).toBeNull();
    expect(readTodoSelection('task-uuid')).toBeNull();
  });
  it('groups date-only deadlines and reads local calendar dates rather than elapsed hours', () => {
    expect(localToday(new Date(2026, 11, 4, 0, 1))).toBe('2026-12-04');
    expect(localToday(new Date(2026, 11, 4, 23, 59))).toBe('2026-12-04');
    expect(plannedGroup('2026-12-03', '2026-12-04')).toBe('overdue');
    expect(plannedGroup('2026-12-04', '2026-12-04')).toBe('today');
    expect(plannedGroup('2027-01-01', '2026-12-04')).toBe('later');
    expect(plannedGroup(null, '2026-12-04')).toBeNull();
  });
});
