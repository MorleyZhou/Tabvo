import { useEffect, useState, type ComponentType } from 'react';
import { useComponents } from '../widget-system/react';
import type {
  ComponentDocumentProps,
  ComponentDocumentRoute,
  ComponentModule,
} from '../widget-system/contract';
import { WidgetBoundary } from '../widget-system/Boundary';
import { navigateWorkspace } from './navigation';
import { useT } from '../ui/store';

export function ComponentDocumentHost({ route }: { route: ComponentDocumentRoute }) {
  const registry = useComponents();
  const module = registry.get(route.componentType);
  const generation = registry.versionOf(route.componentType);
  const [loaded, setLoaded] = useState<{
    module: ComponentModule;
    generation: number;
    View?: ComponentType<ComponentDocumentProps>;
    error?: string;
  } | null>(null);
  const t = useT();
  useEffect(() => {
    if (!module?.document) return;
    let active = true;
    void registry.loadDocument(module.id).then(
      ({ View }) => {
        if (active) setLoaded({ module, generation, View });
      },
      (error) => {
        if (active)
          setLoaded({
            module,
            generation,
            error: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [module, registry, generation]);
  const View =
    loaded?.module === module && loaded?.generation === generation ? loaded?.View : undefined;
  const error =
    loaded?.module === module && loaded?.generation === generation ? loaded?.error : undefined;
  if (!module?.document || error)
    return (
      <div className="document-unavailable">
        <button className="text-button" onClick={() => navigateWorkspace({ kind: 'home' })}>
          {t('返回工作台', 'Back to workspace')}
        </button>
        <p role="status">
          {error ?? t('此组件已停用或不可用。', 'This component is unavailable.')}
        </p>
      </div>
    );
  if (!View) return <p className="loading">{t('正在打开组件…', 'Opening component…')}</p>;
  return (
    <WidgetBoundary key={generation}>
      <View route={route} />
    </WidgetBoundary>
  );
}
