export * from './types';
export * from './crypto';
export * from './repository';
import { TabvoRepository } from './repository';
import { componentRegistry } from '../widget-system/builtins';

export const repository = new TabvoRepository({
  defaultWorkbench: componentRegistry.getDefaultWorkbench,
  validateWorkbench: componentRegistry.validateWorkbench,
  reconcileWorkbenchSizes: componentRegistry.reconcileWorkbenchSizes,
});
