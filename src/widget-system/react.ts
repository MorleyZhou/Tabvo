import { useSyncExternalStore } from 'react';
import { componentRegistry } from './builtins';

export function useComponents() {
  useSyncExternalStore(componentRegistry.subscribe, componentRegistry.getVersion);
  return componentRegistry;
}
