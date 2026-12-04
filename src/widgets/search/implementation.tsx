import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from '@tanstack/react-form';
import { Button } from '../../components/ui/button';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { ChevronDown, Globe, Search } from 'lucide-react';
import { WidgetIcon } from '../../components/WidgetIcon';
import { Modal } from '../../ui/primitives';
import type {
  WidgetPreviewProps,
  WidgetSettingsProps,
  WidgetViewProps,
} from '../../widget-system/contract';
import { searchWeb } from '../../platform/browser';
import { DEFAULT_SEARCH_ENGINE, SEARCH_ENGINES, type SearchEngineId } from '../../platform/search';
import { useT } from '../../ui/store';
import { parseSearchConfig, type SearchConfig } from './config';
import './styles.css';

const engineOrder: readonly SearchEngineId[] = [
  DEFAULT_SEARCH_ENGINE,
  'duckduckgo',
  'google',
  'bing',
];
function engineName(engine: SearchEngineId, language: 'zh-CN' | 'en') {
  return engine === DEFAULT_SEARCH_ENGINE
    ? language === 'en'
      ? 'Browser default'
      : '浏览器默认'
    : SEARCH_ENGINES.find((item) => item.id === engine)!.name;
}
function EngineIcon({
  engine,
  size,
  label = '',
}: {
  engine: SearchEngineId;
  size: number;
  label?: string;
}) {
  return engine === DEFAULT_SEARCH_ENGINE ? (
    <Globe size={size} aria-hidden="true" />
  ) : (
    <img src={`/search/${engine}.svg`} width={size} height={size} alt={label} draggable={false} />
  );
}

export function View({ instance, size, ctx }: WidgetViewProps<SearchConfig>) {
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const compact = size.id === 'compact';
  const engine = instance.config.engine;
  const active = ctx.visibility === 'active' && !ctx.signal.aborted;
  const t = (zh: string, en: string) => (ctx.language === 'en' ? en : zh);
  useEffect(() => {
    function close() {
      setMenuOpen(false);
      setDialogOpen(false);
    }
    if (!active || ctx.editing || !compact) close();
    ctx.signal.addEventListener('abort', close, { once: true });
    return () => ctx.signal.removeEventListener('abort', close);
  }, [active, ctx.editing, compact, ctx.signal]);
  useEffect(() => {
    if (dialogOpen && compact && active && !ctx.editing) input.current?.focus();
  }, [dialogOpen, compact, active, ctx.editing]);
  function selectEngine(value: string) {
    if (saving || ctx.editing || !active || ctx.signal.aborted) return;
    let config: SearchConfig;
    try {
      config = parseSearchConfig({ engine: value });
    } catch (error) {
      ctx.reportError(error);
      return;
    }
    setSaving(true);
    void ctx
      .updateConfig(config)
      .catch((error) => ctx.reportError(error))
      .finally(() => setSaving(false));
  }
  const searchForm = (
    <form
      className="tabvo-search"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving || ctx.editing || !active || ctx.signal.aborted) return;
        void searchWeb(query, engine).catch((error) => ctx.reportError(error));
      }}
    >
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger
          type="button"
          className="tabvo-search-engine-trigger"
          aria-label={t('搜索引擎', 'Search engine')}
          title={engineName(engine, ctx.language)}
          disabled={saving || ctx.editing || !active}
        >
          <EngineIcon engine={engine} size={18} label={engineName(engine, ctx.language)} />
          <ChevronDown size={12} aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="tabvo-search-engine-menu" align="start" sideOffset={16}>
          <DropdownMenuRadioGroup value={engine} onValueChange={selectEngine}>
            {engineOrder.map((value) => (
              <DropdownMenuRadioItem
                className="tabvo-search-engine-choice p-0"
                data-engine={value}
                key={value}
                value={value}
                closeOnClick
                aria-label={engineName(value, ctx.language)}
                title={engineName(value, ctx.language)}
              >
                <EngineIcon engine={value} size={24} />
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="tabvo-search-divider" aria-hidden="true" />
      <Input
        ref={input}
        autoFocus={compact}
        className="h-[50px] flex-1 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
        aria-label={t('搜索网页', 'Search the web')}
        placeholder={t('搜索网页或输入网址', 'Search the web or enter a URL')}
        value={query}
        disabled={saving || ctx.editing || !active}
        onChange={(event) => setQuery(event.target.value)}
        onContextMenu={(event) => event.stopPropagation()}
      />
      {compact && (
        <Button
          type="submit"
          size="icon-sm"
          variant="ghost"
          aria-label={t('搜索', 'Search')}
          disabled={saving || ctx.editing || !active}
        >
          <Search aria-hidden="true" />
        </Button>
      )}
    </form>
  );
  return compact ? (
    <>
      <WidgetIcon
        icon={Search}
        title={t('搜索', 'Search')}
        disabled={ctx.editing || !active}
        onClick={() => {
          if (!ctx.editing && active && !ctx.signal.aborted) setDialogOpen(true);
        }}
      />
      <Modal
        open={dialogOpen && active && !ctx.editing}
        onOpenChange={(open) => {
          setDialogOpen(open && active && !ctx.editing);
          if (!open) setMenuOpen(false);
        }}
        title={t('搜索网页', 'Search the web')}
      >
        {searchForm}
      </Modal>
    </>
  ) : (
    searchForm
  );
}

export function Preview({ instance, size, language }: WidgetPreviewProps<SearchConfig>) {
  if (size.id === 'compact') {
    return (
      <div className="workspace-widget-icon" aria-hidden="true">
        <span className="workspace-widget-symbol">
          <Search size={27} strokeWidth={1.8} />
        </span>
        <span className="workspace-widget-label">{language === 'en' ? 'Search' : '搜索'}</span>
      </div>
    );
  }
  return (
    <div className="tabvo-search-preview" aria-hidden="true">
      <EngineIcon engine={instance.config.engine} size={14} />
      <span>{language === 'en' ? 'Search the web or enter a URL' : '搜索网页或输入网址'}</span>
    </div>
  );
}

export function Settings({ value, onSave, onCancel }: WidgetSettingsProps<SearchConfig>) {
  const t = useT(),
    id = useId();
  const [initial] = useState(() => ({ ...value }));
  const [error, setError] = useState('');
  const form = useForm({
    defaultValues: initial,
    onSubmit: async ({ value }) => {
      setError('');
      try {
        await onSave(parseSearchConfig(value));
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : t('保存失败，请重试。', 'Could not save. Please try again.'),
        );
      }
    },
  });
  return (
    <form
      className="tabvo-search-settings"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!form.state.isSubmitting) void form.handleSubmit();
      }}
    >
      <form.Subscribe selector={(state) => state.isSubmitting}>
        {(saving) => (
          <>
            <form.Field
              name="engine"
              validators={{
                onChange: ({ value }) => {
                  try {
                    parseSearchConfig({ engine: value });
                  } catch {
                    return t('请选择有效的搜索引擎。', 'Choose a valid search engine.');
                  }
                  return undefined;
                },
              }}
            >
              {(field) => (
                <div className="field">
                  <Label htmlFor={`${id}-engine`}>{t('搜索引擎', 'Search engine')}</Label>
                  <NativeSelect
                    id={`${id}-engine`}
                    value={field.state.value}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value as SearchEngineId)}
                    disabled={saving}
                    aria-invalid={field.state.meta.errors.length > 0}
                    aria-describedby={
                      field.state.meta.errors.length ? `${id}-engine-error` : undefined
                    }
                  >
                    {engineOrder.map((value) => (
                      <NativeSelectOption value={value} key={value}>
                        {value === DEFAULT_SEARCH_ENGINE
                          ? t('浏览器默认', 'Browser default')
                          : SEARCH_ENGINES.find((item) => item.id === value)!.name}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                  {!!field.state.meta.errors.length && (
                    <p
                      id={`${id}-engine-error`}
                      className="tabvo-search-settings-error"
                      role="alert"
                    >
                      {field.state.meta.errors.join(' ')}
                    </p>
                  )}
                </div>
              )}
            </form.Field>
            {error && (
              <p className="tabvo-search-settings-error" role="alert">
                {error}
              </p>
            )}
            <div className="tabvo-search-settings-actions">
              <Button variant="outline" type="button" onClick={onCancel} disabled={saving}>
                {t('取消', 'Cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? t('保存中…', 'Saving…') : t('保存', 'Save')}
              </Button>
            </div>
          </>
        )}
      </form.Subscribe>
    </form>
  );
}
