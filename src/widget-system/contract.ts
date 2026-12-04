import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { SidebarComponent } from '../host/types';

/** Shared contract for independently registered component modules. */
export interface WidgetText {
  readonly 'zh-CN': string;
  readonly en: string;
}

export type WidgetCatalogAccent =
  'blue' | 'indigo' | 'violet' | 'pink' | 'orange' | 'yellow' | 'green' | 'teal' | 'slate';

export interface WidgetSize {
  /** Component-owned identifier; each columns × rows geometry is offered once. */
  readonly id: string;
  readonly columns: number;
  readonly rows: number;
}

export type WidgetMultiplicity =
  { readonly mode: 'single' } | { readonly mode: 'multiple'; readonly maxInstances?: number };

/** Configs are JSON data; views receive nested read-only snapshots. */
export type WidgetConfigView<T> = T extends readonly (infer Item)[]
  ? readonly WidgetConfigView<Item>[]
  : T extends object
    ? { readonly [Key in keyof T]: WidgetConfigView<T[Key]> }
    : T;

export interface WidgetConfigContract<C> {
  readonly version: number;
  /** Return a fresh JSON-serializable value for each new instance. */
  createDefault(): C;
  /** Validate untrusted persisted input and return a canonical config or throw. */
  parse(value: unknown): C;
}

export interface WidgetInstance<C = unknown> {
  readonly instanceId: string;
  readonly componentType: string;
  readonly sizeId: string;
  readonly configVersion: number;
  readonly revision: number;
  readonly config: WidgetConfigView<C>;
}

export interface WidgetPlacement {
  readonly instanceId: string;
  readonly x: number;
  readonly y: number;
  /** Last accepted canonical dimensions, also retained for unavailable widgets. */
  readonly width: number;
  readonly height: number;
}

export interface WorkbenchState {
  /** Absent only on layouts saved before the home-screen grid was subdivided. */
  readonly gridVersion?: 2;
  readonly revision: number;
  readonly instances: readonly WidgetInstance[];
  readonly layout: readonly WidgetPlacement[];
}

export type WidgetJsonValue =
  string | number | boolean | null | readonly WidgetJsonValue[] | WidgetJsonObject;

export interface WidgetJsonObject {
  readonly [key: string]: WidgetJsonValue;
}

/** Declare no panel, an interactive panel, or a list backed by a separate projection. */
export type WidgetSidebarBinding =
  | { readonly mode: 'none' }
  | { readonly mode: 'view'; readonly viewId: string }
  | {
      readonly mode: 'list';
      readonly viewId: string;
      readonly projectionId: string;
    };

/** Small per-window route, stored under ViewParams.widget; never a data snapshot. */
export interface WidgetSidebarRoute {
  readonly version: 1;
  readonly sourceInstanceId: string;
  readonly selectedItemId?: string;
}

export interface WidgetSidebarOpenOptions {
  readonly selectedItemId?: string;
}

export interface WidgetSidebarListItem {
  readonly id: string;
}

export interface WidgetSidebarListSnapshot<Item extends WidgetSidebarListItem> {
  readonly revision: number;
  readonly items: readonly WidgetConfigView<Item>[];
}

export interface WidgetSidebarProjection<
  C,
  Scope extends WidgetJsonObject,
  Item extends WidgetSidebarListItem,
> {
  readonly id: string;
  /** Derive from the latest persisted source instance, including its filters. */
  createScope(instance: WidgetInstance<C>): Scope;
  parseScope(value: unknown): Scope;
  read(scope: Scope, signal: AbortSignal): Promise<WidgetSidebarListSnapshot<Item>>;
  /** Business-data changes. The host separately observes source-instance changes. */
  subscribe(scope: Scope, onChange: () => void): () => void;
}

export interface WidgetHostContext<C> {
  readonly language: 'zh-CN' | 'en';
  /** True only during a live layout gesture; there is no separate edit mode. */
  readonly editing: boolean;
  readonly visibility: 'active' | 'suspended';
  /** Aborts instance reads/subscriptions on disposal, not accepted writes. */
  readonly signal: AbortSignal;
  /** Validated, revision-checked persistence; failures leave the previous config. */
  updateConfig(next: C): Promise<void>;
  /** Validate placement and save the requested size immediately. */
  requestSize(sizeId: string): Promise<void>;
  /** Call in a click handler; opens the declared view using this instance's ID. */
  openSidebar(options?: WidgetSidebarOpenOptions): Promise<void>;
  reportError(error: unknown): void;
}

export interface WidgetViewProps<C> {
  readonly instance: WidgetInstance<C>;
  /** The component decides which business content this declared size renders. */
  readonly size: WidgetSize;
  readonly ctx: WidgetHostContext<C>;
}

export interface WidgetSettingsProps<C> {
  readonly value: WidgetConfigView<C>;
  onSave(value: C): Promise<void>;
  onCancel(): void;
}

export interface WidgetPreviewProps<C> {
  readonly instance: WidgetInstance<C>;
  readonly size: WidgetSize;
  readonly language: 'zh-CN' | 'en';
}

export interface WidgetImplementation<C> {
  readonly View: ComponentType<WidgetViewProps<C>>;
  readonly Settings?: ComponentType<WidgetSettingsProps<C>>;
  readonly Preview?: ComponentType<WidgetPreviewProps<C>>;
}

export interface WidgetDefinition<C = unknown> {
  /** Stable developer identifier; never use a localized title or an instance ID. */
  readonly type: string;
  readonly apiVersion: 1;
  readonly title: WidgetText;
  readonly icon: LucideIcon;
  /** Optional discovery metadata; independent from widget content and configuration. */
  readonly catalog?: {
    readonly description: WidgetText;
    readonly accent: WidgetCatalogAccent;
  };
  readonly category: 'tools' | 'reading' | 'developer';
  /** Every widget provides 1×1; additional sizes and their contents belong to the widget. */
  readonly sizes: readonly [WidgetSize, ...WidgetSize[]];
  readonly defaultSizeId: string;
  readonly defaultPlacement?: { readonly x: number; readonly y: number };
  readonly multiplicity: WidgetMultiplicity;
  readonly sidebar: WidgetSidebarBinding;
  readonly config: WidgetConfigContract<C>;
  load(): Promise<WidgetImplementation<C>>;
}

export interface WidgetDocumentSidebarLink {
  readonly token: string;
  readonly sourceInstanceId?: string;
}

export type ComponentDocumentRoute = (
  | { readonly kind: 'component'; readonly componentType: string; readonly itemId: string }
  | { readonly kind: 'new-component'; readonly componentType: string }
) & { readonly sidebarLink?: WidgetDocumentSidebarLink };

export interface ComponentDocumentProps {
  readonly route: ComponentDocumentRoute;
}

/** The registry erases config generics only after definition/config validation. */
export type AnyWidgetDefinition = WidgetDefinition<any>;
export type AnyWidgetImplementation = WidgetImplementation<any>;
export type AnySidebarProjection = WidgetSidebarProjection<any, any, any>;

export interface ComponentModule {
  readonly id: string;
  readonly widget?: AnyWidgetDefinition;
  readonly sidebar?: {
    readonly id: string;
    readonly title: WidgetText;
    readonly icon: string;
    readonly default?: boolean;
    readonly chrome?: 'minimal' | 'standard';
    load(): Promise<SidebarComponent>;
  };
  readonly projections?: readonly {
    readonly id: string;
    load(): Promise<AnySidebarProjection>;
  }[];
  readonly document?: {
    load(): Promise<{ View: ComponentType<ComponentDocumentProps> }>;
  };
}
