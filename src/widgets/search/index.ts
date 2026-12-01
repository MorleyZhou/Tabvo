import { Search } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import { searchConfig, type SearchConfig } from './config';

export const searchDefinition = {
  type: 'search',
  apiVersion: 1,
  title: { 'zh-CN': '搜索', en: 'Search' },
  icon: Search,
  category: 'tools',
  presets: [
    {
      id: 'search-3x1',
      kind: 'wide',
      title: { 'zh-CN': '搜索框', en: 'Search field' },
      columns: 3,
      rows: 1,
    },
  ],
  defaultPresetId: 'search-3x1',
  defaultPlacement: { x: 2, y: 1 },
  multiplicity: { mode: 'single' },
  sidebar: { mode: 'none' },
  config: searchConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<SearchConfig>;

export default { id: 'search', widget: searchDefinition } satisfies ComponentModule;
