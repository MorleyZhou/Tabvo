import { openWorkspace } from '../../platform/workspace';
import { openSidebarView, publishSidebarView } from '../../platform/browser';
import { workspaceSidebarParams } from '../../platform/workspace-link';
import { navigateWorkspace } from '../../workspace/navigation';
import type {
  ComponentDocumentRoute,
  WidgetDocumentSidebarLink,
} from '../../widget-system/contract';
import { browseItemId, type CalendarView } from './views';
let latestOpening = 0;
export type PrepareCalendarNavigation = (target: WidgetDocumentSidebarLink) => () => boolean;

/** Keeps a pending sidebar action within its origin session or its own published successor. */
export class CalendarSidebarNavigationGate {
  private active: { source: string; token: string | undefined } | null = null;
  private generation = 0;
  private pending:
    { source: string; origin: string | undefined; target: string; generation: number } | undefined;

  update(source: string, token: string | undefined) {
    if (this.active?.source !== source || this.active.token !== token) {
      const ownSuccessor =
        this.active?.source === source &&
        this.pending?.source === source &&
        this.pending.generation === this.generation &&
        this.active.token === this.pending.origin &&
        token === this.pending.target;
      if (!ownSuccessor) {
        this.generation++;
        this.pending = undefined;
      }
    }
    this.active = { source, token };
  }

  clear() {
    this.generation++;
    this.active = null;
    this.pending = undefined;
  }

  begin(source: string, origin: string | undefined, target: string): () => boolean {
    if (this.active?.source !== source || this.active.token !== origin) return () => false;
    const request = { source, origin, target, generation: this.generation };
    this.pending = request;
    return () =>
      this.pending === request &&
      request.generation === this.generation &&
      this.active?.source === source &&
      (this.active.token === origin || this.active.token === target);
  }
}

export function calendarRoute(
  itemId?: string,
  previous?: WidgetDocumentSidebarLink,
): ComponentDocumentRoute {
  return {
    ...(itemId ? { kind: 'component' as const, itemId } : { kind: 'new-component' as const }),
    componentType: 'calendar',
    sidebarLink: {
      token: previous?.token ?? crypto.randomUUID(),
      ...(previous?.sourceInstanceId ? { sourceInstanceId: previous.sourceInstanceId } : {}),
    },
  };
}
export function openCalendarWorkspace(
  itemId?: string,
  previous?: WidgetDocumentSidebarLink,
  prepareNavigation: PrepareCalendarNavigation = () => () => true,
): Promise<void> {
  const route = calendarRoute(itemId, previous);
  const isCurrent = prepareNavigation(route.sidebarLink!);
  if (!isCurrent()) return Promise.resolve();
  const sequence = ++latestOpening;
  return publishSidebarView('calendar', workspaceSidebarParams(route, 'attach')).then(() =>
    sequence === latestOpening && isCurrent() ? openWorkspace(route) : undefined,
  );
}
export function openCalendarFromWidget(sourceInstanceId: string, itemId?: string): Promise<void> {
  latestOpening += 1;
  const route = calendarRoute(itemId, { token: crypto.randomUUID(), sourceInstanceId });
  const opening = openSidebarView('calendar', workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
export function navigateCalendar(itemId?: string, previous?: WidgetDocumentSidebarLink) {
  latestOpening += 1;
  navigateWorkspace(calendarRoute(itemId, previous));
}
export function navigateCalendarWithSidebar(
  itemId: string,
  previous?: WidgetDocumentSidebarLink,
): Promise<void> {
  latestOpening += 1;
  const route = calendarRoute(itemId, previous);
  const opening = openSidebarView('calendar', workspaceSidebarParams(route, 'attach'));
  navigateWorkspace(route);
  return opening;
}
export function showCalendarSidebar(
  route: ComponentDocumentRoute,
  selection: { date: string; view: CalendarView; calendarId: string | null },
): Promise<void> {
  const params = route.sidebarLink ? workspaceSidebarParams(route, 'attach') : {};
  return openSidebarView('calendar', { ...params, calendarSelection: { ...selection } });
}
export function openCalendarBrowse(
  view: CalendarView,
  date: string,
  calendarId: string | null,
  link?: WidgetDocumentSidebarLink,
  prepareNavigation?: PrepareCalendarNavigation,
) {
  return openCalendarWorkspace(browseItemId(view, date, calendarId), link, prepareNavigation);
}
