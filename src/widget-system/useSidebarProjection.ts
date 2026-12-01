import { useEffect, useState, useSyncExternalStore } from 'react';
import type {
  WidgetConfigView,
  WidgetInstance,
  WidgetJsonObject,
  WidgetSidebarListItem,
} from './contract';
import type { ComponentRegistry } from './registry';

export type SidebarProjectionSource =
  { readonly instance: WidgetInstance } | { readonly scope: WidgetJsonObject };

export interface SidebarProjectionState<Item extends WidgetSidebarListItem> {
  readonly status: 'loading' | 'ready' | 'error' | 'unavailable';
  readonly items: readonly WidgetConfigView<Item>[];
  readonly error?: unknown;
}

function registration(registry: ComponentRegistry, projectionId: string) {
  const owner = registry
    .list()
    .find((module) => module.projections?.some((entry) => entry.id === projectionId));
  return { ownerId: owner?.id, generation: owner ? registry.versionOf(owner.id) : 0 };
}

/** Own one scope's reads and subscription; late results never survive its disposal. */
export function observeSidebarProjection<Item extends WidgetSidebarListItem>(
  registry: ComponentRegistry,
  projectionId: string,
  source: SidebarProjectionSource,
  onChange: (state: SidebarProjectionState<Item>) => void,
): () => void {
  const owner = registration(registry, projectionId);
  const controller = new AbortController();
  let active = true;
  let sequence = 0;
  let stopBusiness: (() => void) | undefined;
  let stopRegistry: (() => void) | undefined;
  function current() {
    const next = registration(registry, projectionId);
    return active && next.ownerId === owner.ownerId && next.generation === owner.generation;
  }
  function dispose() {
    if (!active) return;
    active = false;
    controller.abort();
    stopRegistry?.();
    try {
      stopBusiness?.();
    } catch {
      // A faulty business cleanup must not retain the host's registration listener.
    }
  }
  function fail(error: unknown) {
    if (current()) onChange({ status: 'error', items: [], error });
  }
  if (!owner.generation) {
    onChange({ status: 'unavailable', items: [] });
    dispose();
    return dispose;
  }
  onChange({ status: 'loading', items: [] });
  stopRegistry = registry.subscribe(() => {
    if (current()) return;
    dispose();
    onChange({ status: 'unavailable', items: [] });
  });
  void registry
    .loadProjection(projectionId)
    .then(async (projection) => {
      if (!current()) return;
      const scope = projection.parseScope(
        'instance' in source ? projection.createScope(source.instance) : source.scope,
      );
      if (!current()) return;
      function refresh() {
        if (!current()) return;
        const request = ++sequence;
        void Promise.resolve()
          .then(() => {
            controller.signal.throwIfAborted();
            return projection.read(scope, controller.signal);
          })
          .then(
            (snapshot) => {
              if (current() && request === sequence)
                onChange({ status: 'ready', items: snapshot.items });
            },
            (error) => {
              if (request === sequence) fail(error);
            },
          );
      }
      const stop = projection.subscribe(scope, refresh);
      if (!current()) {
        stop();
        return;
      }
      stopBusiness = stop;
      refresh();
    })
    .catch(fail);
  return dispose;
}

export function useSidebarProjection<Item extends WidgetSidebarListItem>(
  registry: ComponentRegistry,
  projectionId: string,
  source: SidebarProjectionSource | null,
) {
  useSyncExternalStore(registry.subscribe, registry.getVersion);
  const owner = registration(registry, projectionId);
  const [attempt, setAttempt] = useState(0);
  // Persisted sources are JSON. Equivalent store snapshots must not restart live reads.
  const key = JSON.stringify([projectionId, owner.ownerId, owner.generation, source, attempt]);
  const [result, setResult] = useState<{
    key: string;
    state: SidebarProjectionState<Item>;
  } | null>(null);
  useEffect(() => {
    if (!source || !owner.generation) return;
    return observeSidebarProjection<Item>(registry, projectionId, source, (state) => {
      setResult({ key, state });
    });
  }, [registry, projectionId, key]);
  const state: SidebarProjectionState<Item> =
    !source || !owner.generation
      ? { status: 'unavailable', items: [] }
      : result?.key === key
        ? result.state
        : { status: 'loading', items: [] };
  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
