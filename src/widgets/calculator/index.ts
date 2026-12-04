import { Calculator } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { calculatorConfig, type CalculatorConfig } from './config';

export const calculatorDefinition = {
  type: 'calculator',
  apiVersion: 1,
  title: { 'zh-CN': '计算与换算', en: 'Calculator & converter' },
  icon: Calculator,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '进行数值计算与单位换算，查看本地计算历史。',
      en: 'Calculate, convert units, and revisit your local calculation history.',
    },
    accent: 'slate',
  },
  sizes: [
    { id: 'compact', columns: 1, rows: 1 },
    { id: 'expanded', columns: 4, rows: 5 },
  ],
  defaultSizeId: 'compact',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'view', viewId: 'calculator' },
  config: calculatorConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<CalculatorConfig>;
export default {
  id: 'calculator',
  widget: calculatorDefinition,
  sidebar: {
    id: 'calculator',
    title: { 'zh-CN': '计算历史', en: 'Calculation history' },
    icon: 'calculator',
    load: async () => (await import('./view')).default,
  },
  document: { load: async () => ({ View: (await import('./DocumentPage')).DocumentPage }) },
} satisfies ComponentModule;
