import { repository } from '../../data';
import type { WidgetSidebarProjection } from '../../widget-system/contract';
import {
  TODOS_PROJECTION_ID,
  TODOS_TYPE,
  todosConfig,
  parseTodosConfig,
  selectTodoTasks,
  type TodosConfig,
} from './config';

export interface TodoListItem {
  readonly id: string;
  readonly listId: string;
  readonly title: string;
  readonly completed: boolean;
  readonly dueDate: string | null;
  readonly updatedAt: number;
  readonly important: boolean;
  readonly myDayDate: string | null;
  readonly stepCount: number;
  readonly completedStepCount: number;
}
let readRevision = 0;
type TodosScope = {
  listId: string | null;
  filter: TodosConfig['filter'];
  view?: TodosConfig['view'];
  sort?: TodosConfig['sort'];
};
export const todosProjection: WidgetSidebarProjection<TodosConfig, TodosScope, TodoListItem> = {
  id: TODOS_PROJECTION_ID,
  createScope(instance) {
    if (instance.componentType !== TODOS_TYPE || instance.configVersion !== todosConfig.version)
      throw new Error('待办清单组件来源已失效。');
    return parseTodosConfig(instance.config);
  },
  parseScope: parseTodosConfig,
  async read(scope, signal) {
    const revision = ++readRevision;
    const config = parseTodosConfig(scope);
    signal.throwIfAborted();
    const snapshot = await repository.readSnapshot();
    signal.throwIfAborted();
    if (config.listId && !snapshot.todoLists.some((list) => list.id === config.listId))
      throw new Error('此清单已被删除，请重新选择清单。');
    return {
      revision,
      items: selectTodoTasks(snapshot.todoTasks, config).map(
        ({ id, listId, title, completed, dueDate, updatedAt, important, myDayDate, steps }) => ({
          id,
          listId,
          title,
          completed,
          dueDate,
          updatedAt,
          important: important ?? false,
          myDayDate: myDayDate ?? null,
          stepCount: steps?.length ?? 0,
          completedStepCount: steps?.filter((step) => step.completed).length ?? 0,
        }),
      ),
    };
  },
  subscribe(scope, listener) {
    parseTodosConfig(scope);
    return repository.subscribe(listener);
  },
};
