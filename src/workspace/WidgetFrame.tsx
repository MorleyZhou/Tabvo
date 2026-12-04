import { useEffect, useMemo, useRef, useState } from 'react';
import { useComponents } from '../widget-system/react';
import type {
  AnyWidgetImplementation,
  ComponentModule,
  WidgetHostContext,
  WidgetInstance,
} from '../widget-system/contract';
import { WidgetBoundary } from '../widget-system/Boundary';
import { createWidgetSidebarRequest } from '../widget-system/sidebar';
import { openSidebarView } from '../platform/browser';
import { repository, useTabvo, useT, notice } from '../ui/store';
import { Modal } from '../ui/primitives';

export function useWidgetCode(type: string) {
  const registry = useComponents();
  const module = registry.get(type);
  const generation = registry.versionOf(type);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    module?: ComponentModule;
    generation?: number;
    code?: AnyWidgetImplementation;
    error?: string;
  }>({});
  useEffect(() => {
    if (!module?.widget) return;
    let active = true;
    void registry.loadWidget(type).then(
      (code) => {
        if (active) setResult({ module, generation, code });
      },
      (error) => {
        if (active)
          setResult({
            module,
            generation,
            error: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [module, type, registry, generation, attempt]);
  return {
    registry,
    module,
    generation,
    retry() {
      setResult({});
      setAttempt((value) => value + 1);
    },
    code: result.module === module && result.generation === generation ? result.code : undefined,
    error: result.module === module && result.generation === generation ? result.error : undefined,
  };
}

export function WidgetFrame({
  instance,
  editing,
  onSizeChange,
}: {
  instance: WidgetInstance;
  editing: boolean;
  onSizeChange: (sizeId: string) => Promise<void>;
}) {
  const { snapshot } = useTabvo();
  const t = useT();
  const { registry, generation, code, error, retry } = useWidgetCode(instance.componentType);
  const resolved = registry.resolve(instance);
  const [signalEpoch, setSignalEpoch] = useState(0);
  const controller = useMemo(
    () => new AbortController(),
    [generation, instance.instanceId, signalEpoch],
  );
  useEffect(() => {
    // React may replay effects during development; never keep an aborted signal.
    if (controller.signal.aborted) {
      setSignalEpoch((value) => value + 1);
      return;
    }
    return () => controller.abort();
  }, [controller]);
  const [visibility, setVisibility] = useState<'active' | 'suspended'>(() =>
    document.hidden ? 'suspended' : 'active',
  );
  useEffect(() => {
    const update = () => setVisibility(document.hidden ? 'suspended' : 'active');
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const language = snapshot?.settings.language ?? 'zh-CN';
  const ctx: WidgetHostContext<unknown> = {
    language,
    editing,
    visibility,
    signal: controller.signal,
    updateConfig(next) {
      if (editing)
        return Promise.reject(new Error(t('请先放下组件。', 'Finish moving the widget first.')));
      return repository
        .updateWidgetConfig(instance.instanceId, next, instance.revision)
        .then(() => undefined);
    },
    requestSize(sizeId) {
      try {
        return onSizeChange(sizeId);
      } catch (error) {
        return Promise.reject(error);
      }
    },
    openSidebar(options) {
      if (editing || !snapshot?.settings.workbench)
        return Promise.reject(new Error(t('请先放下组件。', 'Finish moving the widget first.')));
      try {
        const request = createWidgetSidebarRequest(
          registry,
          snapshot.settings.workbench,
          instance.instanceId,
          options,
        );
        return openSidebarView(request.viewId, request.params);
      } catch (error) {
        return Promise.reject(error);
      }
    },
    reportError: notice,
  };
  if (resolved.status !== 'ready' || error)
    return (
      <div className="widget-unavailable" role="status">
        {resolved.status === 'unavailable' ? resolved.reason : error}
        {resolved.status === 'ready' && error && (
          <button className="text-button" onClick={retry}>
            {t('重试', 'Retry')}
          </button>
        )}
      </div>
    );
  if (!code)
    return <div className="widget-unavailable">{t('正在加载组件…', 'Loading widget…')}</div>;
  const View = code.View;
  return (
    <WidgetBoundary key={`${registry.versionOf(instance.componentType)}:${instance.instanceId}`}>
      <View instance={resolved.instance} size={resolved.size} ctx={ctx} />
    </WidgetBoundary>
  );
}

export function WidgetSettingsDialog({
  instance,
  open,
  onOpenChange,
  onOpenChangeComplete,
}: {
  instance: WidgetInstance;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenChangeComplete?: (open: boolean) => void;
}) {
  const { registry, code, error } = useWidgetCode(instance.componentType);
  const t = useT();
  const { snapshot } = useTabvo();
  const language = snapshot?.settings.language ?? 'zh-CN';
  const resolved = registry.resolve(instance);
  const base = useMemo(() => instance, [instance.instanceId]);
  const saving = useRef(false);
  const Settings = code?.Settings;
  return (
    <Modal
      open={open}
      onOpenChange={(nextOpen) => {
        if (nextOpen || !saving.current) onOpenChange(nextOpen);
      }}
      onOpenChangeComplete={onOpenChangeComplete}
      title={
        resolved.status === 'ready'
          ? resolved.definition.title[language]
          : t('组件设置', 'Widget settings')
      }
    >
      {resolved.status !== 'ready' || error ? (
        <p role="alert">{resolved.status === 'unavailable' ? resolved.reason : error}</p>
      ) : !code ? (
        <p>{t('正在加载…', 'Loading…')}</p>
      ) : Settings ? (
        <WidgetBoundary
          key={`${registry.versionOf(instance.componentType)}:${instance.instanceId}`}
        >
          <Settings
            value={resolved.instance.config}
            onCancel={() => {
              if (!saving.current) onOpenChange(false);
            }}
            onSave={async (config) => {
              if (saving.current) return;
              saving.current = true;
              try {
                await repository.updateWidgetConfig(base.instanceId, config, base.revision);
                onOpenChange(false);
              } finally {
                saving.current = false;
              }
            }}
          />
        </WidgetBoundary>
      ) : (
        <p>{t('此组件没有可配置项。', 'This widget has no settings.')}</p>
      )}
    </Modal>
  );
}
