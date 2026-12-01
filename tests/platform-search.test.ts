import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildSearchUrl,
  DEFAULT_SEARCH_ENGINE,
  getSearchDestination,
  isSearchEngineId,
  searchWithEngine,
  type SearchEngineId,
} from '../src/platform/search';
import { searchWeb } from '../src/platform/browser';

const api = vi.hoisted(() => ({
  browser: {
    search: {} as { query?: ReturnType<typeof vi.fn>; search?: ReturnType<typeof vi.fn> },
  },
}));
vi.mock('wxt/browser', () => ({ browser: api.browser }));

let assign: ReturnType<typeof vi.fn>;
let fetch: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.clearAllMocks();
  assign = vi.fn();
  fetch = vi.fn(() => {
    throw new Error('Search must navigate rather than fetch.');
  });
  vi.stubGlobal('location', { assign });
  vi.stubGlobal('fetch', fetch);
  // There is deliberately no tabs, permissions, storage or settings API here.
  api.browser.search = { query: vi.fn(async () => undefined) };
});
afterEach(() => vi.unstubAllGlobals());

describe('explicit search providers', () => {
  it.each([
    ['google', 'https://www.google.com/search?q=Tabvo+workspace'],
    ['bing', 'https://www.bing.com/search?q=Tabvo+workspace'],
    ['duckduckgo', 'https://duckduckgo.com/?q=Tabvo+workspace'],
  ] as const)('constructs the %s search page', (engine, expected) => {
    expect(buildSearchUrl('  Tabvo workspace  ', engine)).toBe(expected);
  });

  it.each(['google', 'bing', 'duckduckgo'] as const)(
    'encodes query text without changing the %s destination',
    (engine) => {
      const text = '标签 😃 &q=other #fragment ?redirect=https://evil.test/ <script> + %2F';
      const result = new URL(buildSearchUrl(text, engine)!);
      expect(result.searchParams.get('q')).toBe(text);
      expect([...result.searchParams.keys()]).toEqual(['q']);
      expect(result.protocol).toBe('https:');
      expect(result.username).toBe('');
      expect(result.password).toBe('');
      expect(result.hash).toBe('');
      expect(result.hostname).not.toBe('evil.test');
    },
  );

  it('refuses arbitrary destinations and inherited object keys as provider IDs', () => {
    for (const value of [
      'https://evil.test/',
      'javascript:alert(1)',
      '__proto__',
      'constructor',
      null,
    ]) {
      expect(isSearchEngineId(value)).toBe(false);
      expect(() => searchWithEngine('Tabvo', value as SearchEngineId)).toThrow('不支持');
    }
    expect(isSearchEngineId('google')).toBe(true);
    expect(assign).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('ignores empty input without starting navigation or a browser API search', async () => {
    expect(buildSearchUrl(' \n\t ', 'google')).toBeNull();
    searchWithEngine('', 'bing');
    await searchWeb(' \n ', 'duckduckgo');
    await searchWeb(' ');
    expect(assign).not.toHaveBeenCalled();
    expect(api.browser.search.query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('navigates the current page without tabs/host grants or the browser search API', async () => {
    await searchWeb('Tabvo 测试', 'bing');
    expect(assign).toHaveBeenCalledWith('https://www.bing.com/search?q=Tabvo+%E6%B5%8B%E8%AF%95');
    expect(api.browser.search.query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('safe direct web addresses', () => {
  it.each([
    [' https://example.com/a?q=one#section ', 'https://example.com/a?q=one#section'],
    ['http://127.0.0.1:8787/newtab.html', 'http://127.0.0.1:8787/newtab.html'],
    ['HTTPS://EXAMPLE.COM', 'https://example.com/'],
  ])('opens a complete HTTP(S) address directly: %s', async (input, expected) => {
    expect(getSearchDestination(input, 'google')).toBe(expected);
    await searchWeb(input, 'google');
    expect(assign).toHaveBeenCalledWith(expected);
    expect(api.browser.search.query).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects URL credentials rather than putting them into navigation or a search request', async () => {
    for (const input of [
      'https://user:secret@example.com/',
      'http://user@example.com/',
      'https://:secret@example.com/',
      'https://user%40name:p%40ss@example.com/',
    ]) {
      await expect(searchWeb(input, 'bing')).rejects.toThrow('账号或密码');
    }
    expect(assign).not.toHaveBeenCalled();
    expect(api.browser.search.query).not.toHaveBeenCalled();
  });

  it.each([
    'javascript:alert(document.domain)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'chrome://extensions',
  ])('treats other schemes as encoded query text: %s', (input) => {
    searchWithEngine(input, 'duckduckgo');
    const result = new URL(assign.mock.calls[0]![0]);
    expect(result.origin).toBe('https://duckduckgo.com');
    expect(result.searchParams.get('q')).toBe(input);
    expect(result.hash).toBe('');
  });

  it('keeps the pure query builder separate and does not guess a scheme for bare hostnames', () => {
    const queryUrl = new URL(buildSearchUrl('https://example.com/', 'google')!);
    expect(queryUrl.origin).toBe('https://www.google.com');
    expect(queryUrl.searchParams.get('q')).toBe('https://example.com/');
    expect(new URL(getSearchDestination('example.com', 'google')!).searchParams.get('q')).toBe(
      'example.com',
    );
    expect(getSearchDestination(' \t ', 'google')).toBeNull();
  });

  it('rejects malformed HTTP(S) URLs and invalid engines before navigating', () => {
    expect(() => searchWithEngine('https://', 'google')).toThrow('有效');
    expect(() => searchWithEngine('https://example.com/', 'arbitrary' as SearchEngineId)).toThrow(
      '不支持',
    );
    expect(assign).not.toHaveBeenCalled();
  });
});

describe('browser-default searches', () => {
  it.each([undefined, DEFAULT_SEARCH_ENGINE])(
    'uses the current Chromium default for preference %s',
    async (engine) => {
      await searchWeb('  Tabvo  ', engine);
      expect(api.browser.search.query).toHaveBeenCalledWith({
        text: 'Tabvo',
        disposition: 'CURRENT_TAB',
      });
      expect(assign).not.toHaveBeenCalled();
    },
  );
  it.each([undefined, DEFAULT_SEARCH_ENGINE])(
    'uses the current Firefox default for preference %s',
    async (engine) => {
      api.browser.search = { search: vi.fn(async () => undefined) };
      await searchWeb('Tabvo', engine);
      expect(api.browser.search.search).toHaveBeenCalledWith({
        query: 'Tabvo',
        disposition: 'CURRENT_TAB',
      });
      expect(assign).not.toHaveBeenCalled();
    },
  );
  it('reports an unavailable default API rather than silently picking a provider', async () => {
    for (const search of [{}, undefined]) {
      Object.assign(api.browser, { search });
      await expect(searchWeb('Tabvo')).rejects.toThrow('Default search is unavailable');
      await expect(searchWeb('Tabvo', DEFAULT_SEARCH_ENGINE)).rejects.toThrow(
        'Default search is unavailable',
      );
    }
    expect(assign).not.toHaveBeenCalled();
  });

  it('has no fixed provider URL and resolves the browser API again for every query', async () => {
    expect(isSearchEngineId(DEFAULT_SEARCH_ENGINE)).toBe(true);
    expect(buildSearchUrl('Tabvo', DEFAULT_SEARCH_ENGINE)).toBeNull();
    expect(getSearchDestination('example.com', DEFAULT_SEARCH_ENGINE)).toBeNull();
    expect(searchWithEngine('Tabvo', DEFAULT_SEARCH_ENGINE)).toBe(false);
    await searchWeb('First', DEFAULT_SEARCH_ENGINE);
    const changedProvider = vi.fn(async () => undefined);
    api.browser.search.query = changedProvider;
    await searchWeb('Second', DEFAULT_SEARCH_ENGINE);
    expect(changedProvider).toHaveBeenCalledWith({
      text: 'Second',
      disposition: 'CURRENT_TAB',
    });
    expect(assign).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([undefined, DEFAULT_SEARCH_ENGINE])(
    'opens a complete web address directly even if the default API is absent: %s',
    async (engine) => {
      api.browser.search = {};
      await searchWeb(' HTTPS://EXAMPLE.COM/a?q=one#section ', engine);
      expect(assign).toHaveBeenCalledWith('https://example.com/a?q=one#section');
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('rejects malformed or credential-bearing web addresses before calling the default API', async () => {
    await expect(searchWeb('https://', DEFAULT_SEARCH_ENGINE)).rejects.toThrow('有效');
    await expect(
      searchWeb('https://user:secret@example.com/', DEFAULT_SEARCH_ENGINE),
    ).rejects.toThrow('账号或密码');
    expect(api.browser.search.query).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it('passes other schemes only as query text to the default API without navigating them', async () => {
    const input = 'javascript:alert(document.domain)';
    await searchWeb(input, DEFAULT_SEARCH_ENGINE);
    expect(api.browser.search.query).toHaveBeenCalledWith({
      text: input,
      disposition: 'CURRENT_TAB',
    });
    expect(assign).not.toHaveBeenCalled();
  });
});
