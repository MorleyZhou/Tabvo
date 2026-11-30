/** Packaged provider definitions only; saved settings select an ID, never a URL. */
export const SEARCH_ENGINES = Object.freeze([
  Object.freeze({
    id: 'google',
    name: 'Google',
    url: 'https://www.google.com/search',
    queryParam: 'q',
  } as const),
  Object.freeze({
    id: 'bing',
    name: 'Bing',
    url: 'https://www.bing.com/search',
    queryParam: 'q',
  } as const),
  Object.freeze({
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    url: 'https://duckduckgo.com/',
    queryParam: 'q',
  } as const),
] as const);

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]['id'];

export function isSearchEngineId(value: unknown): value is SearchEngineId {
  return SEARCH_ENGINES.some((engine) => engine.id === value);
}

/**
 * Query text is a parameter value, never URL syntax or a navigation destination.
 * https://developer.mozilla.org/en-US/docs/Web/API/URLSearchParams/set
 */
export function buildSearchUrl(query: string, engineId: SearchEngineId): string | null {
  const text = query.trim();
  if (!text) return null;
  const engine = SEARCH_ENGINES.find((item) => item.id === engineId);
  if (!engine) throw new Error('不支持这个搜索引擎。');
  const url = new URL(engine.url);
  url.searchParams.set(engine.queryParam, text);
  return url.href;
}

/** Only complete HTTP(S) addresses are direct destinations; every other input stays a query. */
export function getSearchDestination(input: string, engineId: SearchEngineId): string | null {
  const text = input.trim();
  if (!text) return null;
  if (!isSearchEngineId(engineId)) throw new Error('不支持这个搜索引擎。');
  if (!/^https?:\/\//i.test(text)) return buildSearchUrl(text, engineId);
  let destination: URL;
  try {
    destination = new URL(text);
  } catch {
    throw new Error('请输入有效的 HTTP / HTTPS 网址。');
  }
  if (destination.protocol !== 'http:' && destination.protocol !== 'https:') {
    throw new Error('只支持直接打开 HTTP / HTTPS 网址。');
  }
  // Parse userinfo rather than scanning for an @ character in paths or queries.
  // https://developer.mozilla.org/en-US/docs/Web/API/URL/username
  if (destination.username || destination.password) throw new Error('网址不能包含账号或密码。');
  return destination.href;
}

/**
 * Navigate this workbench page. This also works in the local UI preview without
 * an extension API adapter. It does not fetch, read tabs or change the browser's
 * global search preference, and needs no tabs/host permissions.
 * https://developer.mozilla.org/en-US/docs/Web/API/Location/assign
 * https://developer.chrome.com/docs/extensions/reference/api/tabs#permissions
 */
export function searchWithEngine(query: string, engineId: SearchEngineId): void {
  const url = getSearchDestination(query, engineId);
  if (!url) return;
  if (!globalThis.location?.assign)
    throw new Error('Search navigation requires an open workbench page.');
  globalThis.location.assign(url);
}
