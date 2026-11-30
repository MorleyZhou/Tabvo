import { ViewRegistry } from './controller';
export const registry = new ViewRegistry();
registry.register('favorites', async () => (await import('../modules/favorites/view')).default);
registry.register('notes', async () => (await import('../modules/notes/view')).default);
// Acceptance fixture: its registration is the only integration with the host.
registry.register('empty', async () => (await import('../modules/empty')).default);
// Reserved IDs, with no P1/P2 business code loaded or registered in P0.
export const reservedViewIds = ['rss', 'reading', 'sessions', 'command', 'github'] as const;
