import type {
  ComponentDocumentRoute,
  WidgetDocumentSidebarLink,
  WidgetInstance,
} from '../../widget-system/contract';
import { openWorkspace } from '../../platform/workspace';
import { navigateWorkspace } from '../../workspace/navigation';
import { openSidebarView, publishSidebarView } from '../../platform/browser';
import { readWorkspaceSidebarCommand, workspaceSidebarParams } from '../../platform/workspace-link';
import { parseCalculatorConfig } from './config';
import { parseHistoryScope, type CalculatorHistoryScope } from './history';

const identifier = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
let latestOpening = 0;
export function cancelCalculatorNavigation() {
  latestOpening += 1;
}
/** A stable identifier within this source; it is never a credential or a working expression. */
export function calculatorSourceToken(sourceInstanceId: string): string {
  if (!identifier.test(sourceInstanceId)) throw new Error('Invalid calculator source.');
  let hash = 2166136261;
  for (const character of sourceInstanceId)
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return `calculator-${sourceInstanceId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 72)}-${(hash >>> 0).toString(36)}`;
}
export function calculatorRoute(
  link?: WidgetDocumentSidebarLink,
  historyId?: string,
): ComponentDocumentRoute {
  const scope = parseHistoryScope(link ?? { token: crypto.randomUUID() });
  if (historyId !== undefined && !/^[A-Za-z0-9-]{1,36}$/.test(historyId))
    throw new Error('Invalid calculator history.');
  return {
    ...(historyId
      ? { kind: 'component' as const, itemId: `history_${historyId}_${crypto.randomUUID()}` }
      : { kind: 'new-component' as const }),
    componentType: 'calculator',
    sidebarLink: scope,
  };
}
export function readCalculatorHistoryId(itemId: string | undefined): string | undefined {
  return /^history_([A-Za-z0-9-]{1,36})_[0-9a-f-]{36}$/.exec(itemId ?? '')?.[1];
}
export function openCalculatorFromWidget(sourceInstanceId: string): Promise<void> {
  cancelCalculatorNavigation();
  const route = calculatorRoute({
    sourceInstanceId,
    token: calculatorSourceToken(sourceInstanceId),
  });
  const opening = openSidebarView('calculator', workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
export function openCalculatorWorkspace(
  scope: CalculatorHistoryScope,
  historyId?: string,
): Promise<void> {
  const route = calculatorRoute(scope, historyId),
    sequence = ++latestOpening;
  return publishSidebarView('calculator', workspaceSidebarParams(route, 'attach')).then(() =>
    sequence === latestOpening ? openWorkspace(route) : undefined,
  );
}
export function showCalculatorHistory(route: ComponentDocumentRoute): Promise<void> {
  cancelCalculatorNavigation();
  const opening = openSidebarView('calculator', workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
export function returnFromCalculator() {
  cancelCalculatorNavigation();
  navigateWorkspace({ kind: 'home' });
}
export function calculatorHistoryScope(
  params: Readonly<Record<string, unknown>>,
  fallbackToken: string,
): CalculatorHistoryScope | null {
  const command = readWorkspaceSidebarCommand(params);
  const raw = params.widget as Record<string, unknown> | undefined;
  if (
    Object.hasOwn(params, 'workspaceLink') &&
    (!command || command.componentType !== 'calculator')
  )
    return null;
  const sourceInstanceId =
    typeof raw?.sourceInstanceId === 'string' ? raw.sourceInstanceId : undefined;
  if (command?.sourceInstanceId !== sourceInstanceId && command) return null;
  try {
    return parseHistoryScope({
      token: command?.token ?? fallbackToken,
      ...(sourceInstanceId ? { sourceInstanceId } : {}),
    });
  } catch {
    return null;
  }
}
export function resolveCalculatorPanelSource(
  params: Readonly<Record<string, unknown>>,
  instances: readonly WidgetInstance[] | undefined,
) {
  if (Object.keys(params).some((key) => !['widget', 'workspaceLink'].includes(key)))
    return { status: 'invalid' as const };
  if (!Object.hasOwn(params, 'widget')) return { status: 'global' as const };
  const raw = params.widget;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { status: 'invalid' as const };
  const route = raw as Record<string, unknown>;
  if (
    Object.keys(route).some(
      (key) => !['version', 'sourceInstanceId', 'selectedItemId'].includes(key),
    ) ||
    route.version !== 1 ||
    typeof route.sourceInstanceId !== 'string' ||
    !identifier.test(route.sourceInstanceId) ||
    (route.selectedItemId !== undefined &&
      (typeof route.selectedItemId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(route.selectedItemId)))
  )
    return { status: 'invalid' as const };
  const instance = instances?.find((instance) => instance.instanceId === route.sourceInstanceId);
  if (
    !instance ||
    instance.componentType !== 'calculator' ||
    instance.configVersion !== 1 ||
    !['compact', 'expanded'].includes(instance.sizeId)
  )
    return { status: 'invalid' as const };
  try {
    return {
      status: 'bound' as const,
      instance: { ...instance, config: parseCalculatorConfig(instance.config) },
    };
  } catch {
    return { status: 'invalid' as const };
  }
}
