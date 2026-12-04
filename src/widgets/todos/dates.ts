export function localToday(instant = new Date()): string {
  return `${String(instant.getFullYear()).padStart(4, '0')}-${String(instant.getMonth() + 1).padStart(2, '0')}-${String(instant.getDate()).padStart(2, '0')}`;
}
export function plannedGroup(
  dueDate: string | null,
  today = localToday(),
): 'overdue' | 'today' | 'later' | null {
  return dueDate === null
    ? null
    : dueDate < today
      ? 'overdue'
      : dueDate === today
        ? 'today'
        : 'later';
}
