import { Component, useEffect, useState, type ReactNode } from 'react';
import type {
  AnyWidgetDefinition,
  AnyWidgetImplementation,
  WidgetInstance,
  WidgetPreset,
} from '../widget-system/contract';
import { useComponents } from '../widget-system/react';

class PreviewBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface WidgetPreviewProps {
  instance: WidgetInstance;
  preset: WidgetPreset;
  language: 'zh-CN' | 'en';
}

/** Loads only the registered implementation's optional, noninteractive preview. */
export function WidgetPreview({ instance, preset, language }: WidgetPreviewProps) {
  const registry = useComponents();
  const registryVersion = registry.versionOf(instance.componentType);
  const definition = registry.getWidget(instance.componentType);
  const [loaded, setLoaded] = useState<{
    definition: AnyWidgetDefinition;
    registryVersion: number;
    implementation?: AnyWidgetImplementation;
    failed?: boolean;
  } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!definition) return;
    void registry
      .loadWidget(definition.type)
      .then((implementation) => {
        if (alive && registry.getWidget(definition.type) === definition)
          setLoaded({ definition, registryVersion, implementation });
      })
      .catch(() => {
        if (alive && registry.getWidget(definition.type) === definition)
          setLoaded({ definition, registryVersion, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [registry, definition, registryVersion]);
  if (!definition)
    return (
      <span className="wg-preview-state">
        {language === 'en' ? 'Widget unavailable' : '组件不可用'}
      </span>
    );
  const Icon = definition.icon;
  const title = definition.title[language === 'en' ? 'en' : 'zh-CN'];
  const fallback = (
    <div className="wg-preview-fallback">
      <Icon size={28} aria-hidden="true" />
      <span>{title}</span>
    </div>
  );
  if (loaded?.definition !== definition || loaded.registryVersion !== registryVersion)
    return fallback;
  if (loaded.failed)
    return (
      <span className="wg-preview-state">
        {language === 'en' ? 'Preview unavailable' : '预览暂不可用'}
      </span>
    );
  const Preview = loaded.implementation?.Preview;
  if (!Preview) return fallback;
  return (
    <PreviewBoundary
      key={`${registryVersion}:${instance.componentType}:${preset.id}:${instance.revision}`}
      fallback={fallback}
    >
      <Preview instance={instance} preset={preset} language={language} />
    </PreviewBoundary>
  );
}
