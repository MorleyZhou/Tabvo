import { Clock } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { clockConfig, type ClockConfig } from './config';

export const clockDefinition = {
  type: 'clock',
  apiVersion: 1,
  title: { 'zh-CN': '日期时间', en: 'Date and time' },
  icon: Clock,
  category: 'tools',
  presets: [
    {
      id: 'digital-3x1',
      kind: 'wide',
      title: { 'zh-CN': '数字时钟', en: 'Digital clock' },
      columns: 3,
      rows: 1,
    },
    {
      id: 'detail-4x1',
      kind: 'wide',
      title: { 'zh-CN': '详细时钟', en: 'Detailed clock' },
      columns: 4,
      rows: 1,
    },
  ],
  defaultPresetId: 'digital-3x1',
  defaultPlacement: { x: 2, y: 0 },
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'none' },
  config: clockConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<ClockConfig>;

export default { id: 'clock', widget: clockDefinition } satisfies ComponentModule;
