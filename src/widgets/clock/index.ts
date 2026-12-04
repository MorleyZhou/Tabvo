import { Clock } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { clockConfig, type ClockConfig } from './config';

export const clockDefinition = {
  type: 'clock',
  apiVersion: 1,
  title: { 'zh-CN': '日期时间', en: 'Date and time' },
  icon: Clock,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '查看本地及不同时区的日期与时间。',
      en: 'See the date and time in your local or chosen time zone.',
    },
    accent: 'blue',
  },
  sizes: [
    { id: 'compact', columns: 1, rows: 1 },
    {
      id: '1x1',
      columns: 2,
      rows: 2,
    },
    {
      id: '1x2',
      columns: 2,
      rows: 4,
    },
    {
      id: '2x2',
      columns: 4,
      rows: 4,
    },
    {
      id: '3x1',
      columns: 6,
      rows: 2,
    },
    {
      id: '4x1',
      columns: 8,
      rows: 2,
    },
  ],
  defaultSizeId: '3x1',
  defaultPlacement: { x: 4, y: 0 },
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'none' },
  config: clockConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<ClockConfig>;

export default { id: 'clock', widget: clockDefinition } satisfies ComponentModule;
