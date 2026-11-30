import { useState } from 'react';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { CaretDown, Check } from '@phosphor-icons/react';
import { act, notice, repository, useTabvo, useT } from '../ui/store';
import { searchWeb } from '../platform/browser';
import { SEARCH_ENGINES, type SearchEngineId } from '../platform/search';

const engineOrder: SearchEngineId[] = ['duckduckgo', 'google', 'bing'];
export function SearchWidget() {
  const { snapshot } = useTabvo();
  const t = useT();
  const [query, setQuery] = useState('');
  const engineId = snapshot?.settings.searchEngine ?? 'google';
  const [saving, setSaving] = useState(false);
  const engines = engineOrder.map((id) => SEARCH_ENGINES.find((engine) => engine.id === id)!);
  const selected = engines.find((engine) => engine.id === engineId)!;
  return (
    <form
      className="search-widget"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving || !snapshot) return;
        act(searchWeb(query, engineId));
      }}
    >
      <Dropdown.Root>
        <Dropdown.Trigger
          type="button"
          className="search-engine-trigger"
          aria-label={t('搜索引擎', 'Search engine')}
          title={selected.name}
          disabled={saving || !snapshot}
        >
          <img src={`/search/${engineId}.svg`} width="18" height="18" alt={selected.name} />
          <CaretDown size={12} />
        </Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content className="search-engine-menu" align="start" sideOffset={16}>
            <Dropdown.RadioGroup
              value={engineId}
              onValueChange={(value) => {
                if (!engineOrder.includes(value as SearchEngineId)) return;
                setSaving(true);
                void repository
                  .updateSettings({ searchEngine: value as SearchEngineId })
                  .catch(notice)
                  .finally(() => setSaving(false));
              }}
            >
              {engines.map((engine) => (
                <Dropdown.RadioItem
                  className="search-engine-choice"
                  value={engine.id}
                  key={engine.id}
                  aria-label={engine.name}
                  title={engine.name}
                >
                  <img src={`/search/${engine.id}.svg`} width="24" height="24" alt="" />
                  <Dropdown.ItemIndicator className="engine-check">
                    <Check size={10} weight="bold" />
                  </Dropdown.ItemIndicator>
                </Dropdown.RadioItem>
              ))}
            </Dropdown.RadioGroup>
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root>
      <span className="search-divider" aria-hidden="true" />
      <input
        aria-label={t('搜索网页', 'Search the web')}
        placeholder={t('搜索网页或输入网址', 'Search the web or enter a URL')}
        value={query}
        disabled={saving || !snapshot}
        onChange={(event) => setQuery(event.target.value)}
        onContextMenu={(event) => event.stopPropagation()}
      />
    </form>
  );
}
