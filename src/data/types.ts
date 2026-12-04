import type { WorkbenchState } from '../widget-system/contract';

export type { WidgetInstance, WidgetPlacement, WorkbenchState } from '../widget-system/contract';

export interface Space {
  id: string;
  name: string;
  color: string;
  icon: string;
  createdAt: number;
}

export interface NavigationItem {
  id: string;
  type: 'site' | 'folder';
  title: string;
  url?: string;
  icon?: string;
  folderId: string | null;
  spaceId: string;
  order: number;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  updatedAt: number;
}

export interface NoteHistory {
  id: string;
  noteId: string;
  title: string;
  body: string;
  createdAt: number;
}

export interface TodoList {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface TodoStep {
  id: string;
  title: string;
  completed: boolean;
}

export interface TodoTask {
  id: string;
  listId: string;
  title: string;
  description: string;
  dueDate: string | null;
  completed: boolean;
  important?: boolean;
  myDayDate?: string | null;
  steps?: TodoStep[];
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export interface NewTodoTask {
  title: string;
  description?: string;
  dueDate?: string | null;
  important?: boolean;
  myDayDate?: string | null;
  steps?: TodoStep[];
}

export type TodoTaskPatch = Partial<
  Pick<TodoTask, 'title' | 'description' | 'dueDate' | 'important' | 'myDayDate' | 'steps'>
>;

export interface Calendar {
  id: string;
  title: string;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export interface NewCalendarEvent {
  title: string;
  description?: string;
  allDay: boolean;
  /** All-day events use dates with an exclusive end; timed events use UTC ISO instants. */
  start: string;
  end: string;
  timeZone: string;
}

export interface CalendarEvent extends Required<NewCalendarEvent> {
  id: string;
  calendarId: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
}

export type CalendarEventPatch = Partial<NewCalendarEvent>;

export interface Settings {
  currentSpaceId: string;
  defaultSpaceId: string;
  language: 'zh-CN' | 'en';
  /** Omitted uses the catalog defaults; empty instances/layout is deliberately empty. */
  workbench?: WorkbenchState;
}

export interface Snapshot {
  spaces: Space[];
  navigation: NavigationItem[];
  notes: Note[];
  noteHistory: NoteHistory[];
  todoLists: TodoList[];
  todoTasks: TodoTask[];
  calendars: Calendar[];
  calendarEvents: CalendarEvent[];
  settings: Settings;
}

export interface NewNavigation {
  type: 'site' | 'folder';
  title: string;
  url?: string;
  icon?: string;
  folderId?: string | null;
  spaceId: string;
  order?: number;
}
