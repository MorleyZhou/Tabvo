import { Search } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { searchConfig, type SearchConfig } from './config';

export const searchDefinition = {
  type: 'search',
  apiVersion: 1,
  title: { 'zh-CN': '搜索', en: 'Search' },
  icon: Search,
  category: 'tools',
  catalog: {
    description: {
      'zh-CN': '使用默认或自选引擎搜索，直接打开网址。',
      en: 'Search with your default or chosen engine, or open a web address.',
    },
    accent: 'teal',
  },
  sizes: [
    { id: 'compact', columns: 1, rows: 1 },
    {
      id: '3x1',
      columns: 6,
      rows: 2,
    },
  ],
  defaultSizeId: '3x1',
  defaultPlacement: { x: 4, y: 2 },
  multiplicity: { mode: 'single' },
  sidebar: { mode: 'none' },
  config: searchConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<SearchConfig>;

export default { id: 'search', widget: searchDefinition } satisfies ComponentModule;
