import type {
  AnyWidgetDefinition,
  WidgetInstance,
  WidgetSize,
  WorkbenchState,
} from '../widget-system/contract';
import { assertJson } from '../widget-system/registry';

/** Browsing the library never changes an instance or its configured size. */
export function gallerySize(definition: AnyWidgetDefinition, requestedId?: string): WidgetSize {
  return (
    definition.sizes.find((size) => size.id === requestedId) ??
    definition.sizes.find((size) => size.id === definition.defaultSizeId) ??
    definition.sizes[0]
  );
}

export function galleryAvailability(definition: AnyWidgetDefinition, state: WorkbenchState) {
  const count = state.instances.filter(
    (instance) => instance.componentType === definition.type,
  ).length;
  const limit =
    definition.multiplicity.mode === 'single' ? 1 : definition.multiplicity.maxInstances;
  return { count, atLimit: limit !== undefined && count >= limit };
}

/** A detached, static example; opening details does not read business records or save a widget. */
export function createGalleryPreview(
  definition: AnyWidgetDefinition,
  size: WidgetSize,
): WidgetInstance | null {
  if (
    !definition.sizes.some(
      (entry) => entry.id === size.id && entry.columns === size.columns && entry.rows === size.rows,
    )
  )
    return null;
  try {
    const config = definition.config.parse(structuredClone(definition.config.createDefault()));
    assertJson(config);
    return {
      instanceId: `preview-${definition.type}`,
      componentType: definition.type,
      sizeId: size.id,
      configVersion: definition.config.version,
      revision: 0,
      config: structuredClone(config),
    };
  } catch {
    return null;
  }
}
