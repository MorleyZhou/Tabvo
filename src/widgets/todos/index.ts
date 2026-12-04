import { ListChecks } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import {
  TODOS_TYPE,
  TODOS_VIEW_ID,
  TODOS_PROJECTION_ID,
  todosConfig,
  todosSizes,
  todosTitle,
  type TodosConfig,
} from './config';

export const todosWidget: WidgetDefinition<TodosConfig> = {
  type: TODOS_TYPE,
  apiVersion: 1,
  title: todosTitle,
  icon: ListChecks,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '用清单、我的一天和重要标记整理任务。',
      en: 'Organize tasks with lists, My Day, and important flags.',
    },
    accent: 'green',
  },
  sizes: todosSizes,
  defaultSizeId: '2x1',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'list', viewId: TODOS_VIEW_ID, projectionId: TODOS_PROJECTION_ID },
  config: todosConfig,
  async load() {
    const [{ TodoWidget }, { TodoSettings }, { TodoPreview }] = await Promise.all([
      import('./Widget'),
      import('./Settings'),
      import('./Preview'),
    ]);
    return { View: TodoWidget, Settings: TodoSettings, Preview: TodoPreview };
  },
};
export default {
  id: TODOS_TYPE,
  widget: todosWidget,
  sidebar: {
    id: TODOS_VIEW_ID,
    title: todosTitle,
    icon: 'list-checks',
    load: async () => (await import('./view')).default,
  },
  projections: [
    { id: TODOS_PROJECTION_ID, load: async () => (await import('./projection')).todosProjection },
  ],
  document: { load: async () => ({ View: (await import('./DocumentPage')).DocumentPage }) },
} satisfies ComponentModule;
