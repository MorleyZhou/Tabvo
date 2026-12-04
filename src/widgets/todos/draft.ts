import type { TodoTask } from '../../data/types';
/** An immediate flag may advance the editor only while persisted editable content is unchanged. */
export function canAdvanceTodoDraft(base: TodoTask, latest: TodoTask): boolean {
  return (
    base.id === latest.id &&
    base.listId === latest.listId &&
    base.title === latest.title &&
    base.description === latest.description &&
    base.dueDate === latest.dueDate &&
    JSON.stringify(base.steps ?? []) === JSON.stringify(latest.steps ?? [])
  );
}
