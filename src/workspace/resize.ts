import type { WidgetSize, WorkbenchState } from '../widget-system/contract';
import { resizeWidget } from './layout';

export class WidgetSizeChangeError extends Error {
  constructor(readonly code: 'BUSY' | 'UNAVAILABLE' | 'NO_ROOM') {
    super(code);
  }
}

export interface WidgetSizeChangeHost {
  readonly state: WorkbenchState;
  readonly blocked: boolean;
  /** Shared with other workbench writes; acquired before yielding to a promise. */
  readonly lock: { current: boolean };
  getSize(componentType: string, sizeId: string): WidgetSize | undefined;
  save(next: WorkbenchState, expectedRevision: number): Promise<WorkbenchState>;
  commit(saved: WorkbenchState): void;
  setSaving(saving: boolean): void;
}

/** Each size change saves directly against the original workbench revision. */
export async function applyWidgetSizeChange(
  host: WidgetSizeChangeHost,
  instanceId: string,
  sizeId: string,
): Promise<'unchanged' | 'saved'> {
  if (host.blocked || host.lock.current) throw new WidgetSizeChangeError('BUSY');
  const instance = host.state.instances.find((entry) => entry.instanceId === instanceId);
  const size = instance && host.getSize(instance.componentType, sizeId);
  if (!instance || !size) throw new WidgetSizeChangeError('UNAVAILABLE');
  if (instance.sizeId === size.id) return 'unchanged';
  const layout = resizeWidget(host.state.layout, instanceId, size);
  if (!layout) throw new WidgetSizeChangeError('NO_ROOM');
  const next: WorkbenchState = {
    ...host.state,
    instances: host.state.instances.map((entry) =>
      entry.instanceId === instanceId ? { ...entry, sizeId: size.id } : entry,
    ),
    layout,
  };
  host.lock.current = true;
  try {
    host.setSaving(true);
    const saved = await host.save(next, host.state.revision);
    host.commit(saved);
    return 'saved';
  } finally {
    host.lock.current = false;
    host.setSaving(false);
  }
}
