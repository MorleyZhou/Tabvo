import type { ComponentModule } from '../../widget-system/contract';

export default {
  id: 'favorites',
  sidebar: {
    id: 'favorites',
    title: { 'zh-CN': '收藏', en: 'Favorites' },
    icon: 'star',
    default: true,
    chrome: 'minimal',
    load: async () => (await import('./Sidebar')).default,
  },
} satisfies ComponentModule;
