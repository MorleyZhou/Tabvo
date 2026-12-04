import { CalendarDays } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { countdownConfig, type CountdownConfig } from './config';

export const countdownDefinition = {
  type: 'countdown',
  apiVersion: 1,
  title: { 'zh-CN': '倒数日', en: 'Countdown' },
  icon: CalendarDays,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '按所选时区计算重要日期还剩或已过的天数。',
      en: 'Count calendar days until or since a date in your chosen time zone.',
    },
    accent: 'pink',
  },
  sizes: [
    { id: 'compact', columns: 1, rows: 1 },
    { id: '1x1', columns: 2, rows: 2 },
    { id: '2x1', columns: 4, rows: 2 },
  ],
  defaultSizeId: '1x1',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'none' },
  config: countdownConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<CountdownConfig>;

export default { id: 'countdown', widget: countdownDefinition } satisfies ComponentModule;
