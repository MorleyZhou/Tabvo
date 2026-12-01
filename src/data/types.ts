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
