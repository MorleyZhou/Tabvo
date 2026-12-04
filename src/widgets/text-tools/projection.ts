import type { WidgetSidebarProjection } from '../../widget-system/contract';
import {
  TEXT_TOOL_IDS,
  TEXT_TOOLS_PROJECTION_ID,
  TEXT_TOOLS_TYPE,
  parseTextToolsConfig,
  type TextToolsConfig,
  type TextToolId,
} from './config';

export interface TextToolListItem {
  readonly id: TextToolId;
}
type Scope = { defaultTool: TextToolId };

/** Navigation metadata only. Working text is never read, stored, or projected. */
export const textToolsProjection: WidgetSidebarProjection<
  TextToolsConfig,
  Scope,
  TextToolListItem
> = {
  id: TEXT_TOOLS_PROJECTION_ID,
  createScope(instance) {
    if (
      instance.componentType !== TEXT_TOOLS_TYPE ||
      instance.configVersion !== 1 ||
      instance.sizeId !== 'compact'
    )
      throw new Error('文本工具来源已失效。');
    return parseTextToolsConfig(instance.config);
  },
  parseScope: parseTextToolsConfig,
  async read(scope, signal) {
    parseTextToolsConfig(scope);
    signal.throwIfAborted();
    return { revision: 1, items: TEXT_TOOL_IDS.map((id) => ({ id })) };
  },
  subscribe(scope) {
    parseTextToolsConfig(scope);
    return () => {};
  },
};
