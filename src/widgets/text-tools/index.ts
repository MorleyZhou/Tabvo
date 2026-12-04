import { FileCode2 } from 'lucide-react';
import type { ComponentModule, WidgetDefinition } from '../../widget-system/contract';
import {
  TEXT_TOOLS_TYPE,
  TEXT_TOOLS_VIEW_ID,
  TEXT_TOOLS_PROJECTION_ID,
  textToolsConfig,
  type TextToolsConfig,
} from './config';

export const textToolsDefinition = {
  type: TEXT_TOOLS_TYPE,
  apiVersion: 1,
  title: { 'zh-CN': '本地文本工具', en: 'Local text tools' },
  icon: FileCode2,
  category: 'developer',
  catalog: {
    description: {
      'zh-CN': '在本机格式化 JSON、转换编码并比较文本。',
      en: 'Format JSON, convert text encodings, and compare text locally.',
    },
    accent: 'violet',
  },
  sizes: [{ id: 'compact', columns: 1, rows: 1 }],
  defaultSizeId: 'compact',
  multiplicity: { mode: 'multiple' },
  sidebar: { mode: 'list', viewId: TEXT_TOOLS_VIEW_ID, projectionId: TEXT_TOOLS_PROJECTION_ID },
  config: textToolsConfig,
  load: () => import('./implementation'),
} satisfies WidgetDefinition<TextToolsConfig>;

export default {
  id: TEXT_TOOLS_TYPE,
  widget: textToolsDefinition,
  sidebar: {
    id: TEXT_TOOLS_VIEW_ID,
    title: textToolsDefinition.title,
    icon: 'file-code',
    load: async () => (await import('./view')).default,
  },
  projections: [
    {
      id: TEXT_TOOLS_PROJECTION_ID,
      load: async () => (await import('./projection')).textToolsProjection,
    },
  ],
  document: { load: async () => ({ View: (await import('./DocumentPage')).DocumentPage }) },
} satisfies ComponentModule;
