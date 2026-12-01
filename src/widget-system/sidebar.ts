import type { WidgetSidebarOpenOptions, WidgetSidebarRoute, WorkbenchState } from './contract';
import type { ComponentRegistry } from './registry';

const itemId = /^[A-Za-z0-9_-]{1,100}$/;

/** Pure and synchronous so the caller can immediately open the native panel. */
export function createWidgetSidebarRequest(
  registry: ComponentRegistry,
  state: WorkbenchState,
  instanceId: string,
  options: WidgetSidebarOpenOptions = {},
) {
  const instance = state.instances.find((entry) => entry.instanceId === instanceId);
  if (!instance) throw new Error('组件实例不存在。');
  const resolved = registry.resolve(instance);
  if (resolved.status !== 'ready') throw new Error(resolved.reason);
  const binding = resolved.definition.sidebar;
  if (binding.mode === 'none') throw new Error('此组件没有侧栏列表。');
  if (options.selectedItemId !== undefined && !itemId.test(options.selectedItemId))
    throw new Error('无效的列表条目。');
  const route: WidgetSidebarRoute = {
    version: 1,
    sourceInstanceId: instanceId,
    ...(options.selectedItemId ? { selectedItemId: options.selectedItemId } : {}),
  };
  return { viewId: binding.viewId, params: { widget: route } };
}
