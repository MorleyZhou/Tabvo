import {
  DEFAULT_SEARCH_ENGINE,
  isSearchEngineId,
  type SearchEngineId,
} from '../../platform/search';

export interface SearchConfig {
  engine: SearchEngineId;
}

export function createSearchConfig(): SearchConfig {
  return { engine: DEFAULT_SEARCH_ENGINE };
}

/** An instance stores only a packaged provider ID, never a destination URL. */
export function parseSearchConfig(value: unknown): SearchConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid search configuration.');
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, 'engine') ||
    !isSearchEngineId(input.engine)
  )
    throw new Error('Invalid search engine.');
  return { engine: input.engine };
}

export const searchConfig = {
  version: 1,
  createDefault: createSearchConfig,
  parse: parseSearchConfig,
} as const;
