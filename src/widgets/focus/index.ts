import { Timer } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { focusConfig, type FocusConfig } from './config';

export const focusDefinition = {
  type: 'focus',
  apiVersion: 1,
  title: { 'zh-CN': '专注计时', en: 'Focus timer' },
  icon: Timer,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '安排专注与休息，随时暂停或继续计时。',
      en: 'Time focus sessions and breaks, with pause and resume controls.',
    },
    accent: 'orange',
  },
  sizes: [
    { id: 'compact', columns: 1, rows: 1 },
    { id: '1x1', columns: 2, rows: 2 },
    { id: '2x1', columns: 4, rows: 2 },
  ],
  defaultSizeId: '2x1',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'none' },
  config: focusConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<FocusConfig>;

export default { id: 'focus', widget: focusDefinition } satisfies ComponentModule;
