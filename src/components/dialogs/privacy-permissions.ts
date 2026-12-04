export interface PrivacyPermissions {
  readonly permissions: readonly string[];
  readonly origins: readonly string[];
}

type LocalizedText = { readonly 'zh-CN': string; readonly en: string };

const descriptions: Record<string, { title: LocalizedText; purpose: LocalizedText }> = {
  storage: {
    title: { 'zh-CN': '页面联动', en: 'Page navigation' },
    purpose: {
      'zh-CN': '临时保存侧栏与工作台的页面状态。',
      en: 'Keep temporary page state between the sidebar and workspace.',
    },
  },
  activeTab: {
    title: { 'zh-CN': '当前网页', en: 'Current page' },
    purpose: {
      'zh-CN': '点击扩展后，临时获取当前网页的标题和地址。',
      en: 'Temporarily access the current page title and address after you click the extension.',
    },
  },
  search: {
    title: { 'zh-CN': '浏览器搜索', en: 'Browser search' },
    purpose: {
      'zh-CN': '使用浏览器的默认搜索引擎。',
      en: 'Search with your browser’s default search engine.',
    },
  },
  sidePanel: {
    title: { 'zh-CN': '侧边栏', en: 'Sidebar' },
    purpose: {
      'zh-CN': '在网页旁显示收藏和便笺列表。',
      en: 'Show favorites and notes alongside your webpages.',
    },
  },
  tabs: {
    title: { 'zh-CN': '标签页信息', en: 'Tab information' },
    purpose: {
      'zh-CN': '允许读取标签页的标题和地址，用于收藏时自动填写。',
      en: 'Access tab titles and addresses to fill in a favorite.',
    },
  },
  favicon: {
    title: { 'zh-CN': '网站图标', en: 'Website icons' },
    purpose: {
      'zh-CN': '通过浏览器显示收藏网站的图标。',
      en: 'Display website icons provided by the browser.',
    },
  },
};

/** Reflect granted capabilities only; activeTab never implies an active page grant. */
export function summarizePrivacyPermissions(value: PrivacyPermissions) {
  const permissions = [...new Set(value.permissions)];
  return {
    tabInformationAllowed: permissions.includes('tabs'),
    origins: [...new Set(value.origins)],
    permissions: permissions.map((id) => ({
      id,
      title: descriptions[id]?.title ?? { 'zh-CN': id, en: id },
      purpose: descriptions[id]?.purpose ?? {
        'zh-CN': '此浏览器提供的扩展能力。',
        en: 'An extension capability provided by this browser.',
      },
    })),
  };
}
