export const TEXT_TOOLS_TYPE = 'text-tools';
export const TEXT_TOOLS_VIEW_ID = 'text-tools';
export const TEXT_TOOLS_PROJECTION_ID = 'text-tools.tools';
export const TEXT_TOOL_IDS = ['json', 'url', 'base64', 'uuid', 'diff'] as const;
export type TextToolId = (typeof TEXT_TOOL_IDS)[number];
export function isTextToolId(value: unknown): value is TextToolId {
  return typeof value === 'string' && TEXT_TOOL_IDS.includes(value as TextToolId);
}
export interface TextToolsConfig {
  defaultTool: TextToolId;
}

export function parseTextToolsConfig(value: unknown): TextToolsConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid text tools configuration.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, 'defaultTool') ||
    !TEXT_TOOL_IDS.includes(input.defaultTool as TextToolId)
  )
    throw new Error('Invalid text tools configuration.');
  return { defaultTool: input.defaultTool as TextToolId };
}

export const textToolsConfig = {
  version: 1,
  createDefault: (): TextToolsConfig => ({ defaultTool: 'json' }),
  parse: parseTextToolsConfig,
} as const;

export const toolTitles: Record<TextToolId, { 'zh-CN': string; en: string }> = {
  json: { 'zh-CN': 'JSON 格式化', en: 'JSON formatter' },
  url: { 'zh-CN': 'URL 组件编解码', en: 'URL component codec' },
  base64: { 'zh-CN': 'UTF-8 Base64', en: 'UTF-8 Base64' },
  uuid: { 'zh-CN': 'UUID 生成器', en: 'UUID generator' },
  diff: { 'zh-CN': '逐行文本比较', en: 'Line-by-line comparison' },
};
