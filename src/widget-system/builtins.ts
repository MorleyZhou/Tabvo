import type { ComponentModule } from './contract';
import { ComponentRegistry } from './registry';

export const componentRegistry = new ComponentRegistry();
const modules = import.meta.glob<ComponentModule>('../widgets/*/index.ts', {
  eager: true,
  import: 'default',
});
const disposers = Object.values(modules).map((module) => componentRegistry.register(module));
if (import.meta.hot) import.meta.hot.dispose(() => disposers.forEach((dispose) => dispose()));
