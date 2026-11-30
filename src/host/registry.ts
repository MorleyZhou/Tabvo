import { ViewRegistry } from './controller';
import { favoritesMeta } from '../modules/favorites/meta';
import { notesMeta } from '../modules/notes/meta';
export const registry = new ViewRegistry();
export const sidebarEntries = [favoritesMeta, notesMeta];
registry.register(
  favoritesMeta.id,
  async () => (await import('../modules/favorites/view')).default,
);
registry.register(notesMeta.id, async () => (await import('../modules/notes/view')).default);
// Acceptance fixture: its registration is the only integration with the host.
registry.register('empty', async () => (await import('../modules/empty')).default);
// Reserved IDs, with no P1/P2 business code loaded or registered in P0.
export const reservedViewIds = ['rss', 'reading', 'sessions', 'command', 'github'] as const;
