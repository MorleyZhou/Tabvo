import { Notebook } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import {
  NOTES_PROJECTION_ID,
  NOTES_TYPE,
  NOTES_VIEW_ID,
  notesConfig,
  notesSizes,
  notesTitle,
  type NotesConfig,
} from './config';

export const notesWidget: WidgetDefinition<NotesConfig> = {
  type: NOTES_TYPE,
  apiVersion: 1,
  title: notesTitle,
  icon: Notebook,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '记录想法与正文，通过侧栏切换便笺。',
      en: 'Capture ideas and writing, and switch notes in the sidebar.',
    },
    accent: 'yellow',
  },
  sizes: notesSizes,
  defaultSizeId: '2x1',
  defaultPlacement: { x: 10, y: 2 },
  multiplicity: { mode: 'single' },
  sidebar: { mode: 'list', viewId: NOTES_VIEW_ID, projectionId: NOTES_PROJECTION_ID },
  config: notesConfig,
  async load() {
    const [{ NotesWidget }, { NotesSettings }, { NotesPreview }] = await Promise.all([
      import('./Widget'),
      import('./Settings'),
      import('./Preview'),
    ]);
    return { View: NotesWidget, Settings: NotesSettings, Preview: NotesPreview };
  },
};

const notesModule: ComponentModule = {
  id: NOTES_TYPE,
  widget: notesWidget,
  sidebar: {
    id: NOTES_VIEW_ID,
    title: notesTitle,
    icon: 'notebook',
    load: async () => (await import('./view')).default,
  },
  projections: [
    {
      id: NOTES_PROJECTION_ID,
      load: async () => (await import('./projection')).notesProjection,
    },
  ],
  document: {
    load: async () => ({ View: (await import('./DocumentPage')).DocumentPage }),
  },
};

export default notesModule;
