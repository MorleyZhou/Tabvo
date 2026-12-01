import { Notebook } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import {
  NOTES_PROJECTION_ID,
  NOTES_TYPE,
  NOTES_VIEW_ID,
  notesConfig,
  notesPresets,
  notesTitle,
  type NotesConfig,
} from './config';

export const notesWidget: WidgetDefinition<NotesConfig> = {
  type: NOTES_TYPE,
  apiVersion: 1,
  title: notesTitle,
  icon: Notebook,
  category: 'tools',
  presets: notesPresets,
  defaultPresetId: 'list-2x1',
  defaultPlacement: { x: 5, y: 1 },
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
