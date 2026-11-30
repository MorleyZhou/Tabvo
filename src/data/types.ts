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

export interface SessionTab {
  url: string;
  title: string;
  pinned: boolean;
  order: number;
  /** Tabvo's own group UUID; never a browser tab ID or browser group ID. */
  group?: string;
}

export interface SessionGroup {
  id: string;
  title: string;
  color?: string;
}

export interface LocalSession {
  id: string;
  title: string;
  createdAt: number;
  tabs: SessionTab[];
  groups: SessionGroup[];
}

export interface Settings {
  currentSpaceId: string;
  defaultSpaceId: string;
  language: 'zh-CN' | 'en';
  searchEngine: 'google' | 'bing' | 'duckduckgo';
}

export interface Snapshot {
  spaces: Space[];
  navigation: NavigationItem[];
  notes: Note[];
  noteHistory: NoteHistory[];
  sessions: LocalSession[];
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

export interface NewSession {
  title: string;
  tabs: SessionTab[];
  groups?: SessionGroup[];
}
