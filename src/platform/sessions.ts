import { browser } from 'wxt/browser';
import type { NavigationItem, SessionGroup, SessionTab } from '../data/types';
import { safeWebUrl, supportsNativeGroups } from './browser';

export interface SessionSnapshot {
  tabs: SessionTab[];
  groups: SessionGroup[];
}

interface NativeTab {
  id?: number;
  url?: string;
  pendingUrl?: string;
  title?: string;
  pinned: boolean;
  index: number;
  groupId?: number;
}

interface OptionalGroupApis {
  tabGroups?: {
    get(id: number): Promise<{ title?: string; color?: string }>;
    update(id: number, properties: { title?: string; color?: string }): Promise<unknown>;
  };
  tabs: {
    group?: (options: { tabIds: number[] }) => Promise<number>;
  };
}

function groupApis(): OptionalGroupApis {
  return browser as unknown as OptionalGroupApis;
}

export function hasTabsPermission(): Promise<boolean> {
  // Query each time, never retain an authorization flag in module state.
  return browser.permissions.contains({ permissions: ['tabs'] });
}

/** These two safe markers also survive moving between Firefox and Chromium. */
export function sessionUrl(input: string, ownNewtab?: string): string {
  if (
    input === ownNewtab ||
    input === 'chrome://newtab/' ||
    input === 'edge://newtab/' ||
    input === 'about:newtab' ||
    input === 'about:home'
  )
    return 'about:newtab';
  if (input === 'about:blank') return input;
  return safeWebUrl(input);
}

/** Pure conversion: native tab and group identifiers never enter the result. */
export function snapshotTabs(
  tabs: NativeTab[],
  groups = new Map<number, { title?: string; color?: string }>(),
  ownNewtab?: string,
): SessionSnapshot {
  if (!tabs.length) throw new Error('There are no tabs to save.');
  if (tabs.length > 500) throw new Error('A session can contain at most 500 tabs.');
  const localGroupIds = new Map<number, string>();
  const result: SessionSnapshot = { tabs: [], groups: [] };
  for (const [order, tab] of [...tabs].sort((a, b) => a.index - b.index).entries()) {
    let url: string;
    try {
      url = sessionUrl(tab.url || tab.pendingUrl || '', ownNewtab);
    } catch {
      throw new Error(
        `This window contains a protected or unsupported page (${tab.title || 'untitled'}). Close it before saving; no partial session was saved.`,
      );
    }
    const item: SessionTab = {
      url,
      title: tab.title || url,
      pinned: Boolean(tab.pinned),
      order,
    };
    if (typeof tab.groupId === 'number' && tab.groupId >= 0) {
      let ownId = localGroupIds.get(tab.groupId);
      if (!ownId) {
        ownId = crypto.randomUUID();
        localGroupIds.set(tab.groupId, ownId);
        const metadata = groups.get(tab.groupId);
        result.groups.push({
          id: ownId,
          title: metadata?.title || `Group ${result.groups.length + 1}`,
          ...(metadata?.color ? { color: metadata.color } : {}),
        });
      }
      item.group = ownId;
    }
    result.tabs.push(item);
  }
  return result;
}

/** Invoke directly from a user click. Request happens before the first await. */
export function captureCurrentWindow(): Promise<SessionSnapshot> {
  // Checking `contains` then awaiting before request would lose Firefox's user
  // gesture. Requesting an already-granted permission does not prompt again.
  const supportsGroups = supportsNativeGroups();
  if (supportsGroups === undefined)
    return Promise.reject(new Error('Tabvo is still preparing this browser. Please try again.'));
  const requested: ('tabs' | 'tabGroups')[] = supportsGroups ? ['tabs', 'tabGroups'] : ['tabs'];
  const authorization = browser.permissions.request({ permissions: requested });
  return authorization.then(async (granted) => {
    if (!granted || !(await hasTabsPermission()))
      throw new Error('Tab permission is required to save this window. Nothing was saved.');
    const tabs = (await browser.tabs.query({ currentWindow: true })) as NativeTab[];
    const metadata = new Map<number, { title?: string; color?: string }>();
    const groups = groupApis().tabGroups;
    if (groups && (await browser.permissions.contains({ permissions: ['tabGroups'] }))) {
      const ids = [
        ...new Set(
          tabs
            .map((tab) => tab.groupId)
            .filter((id): id is number => typeof id === 'number' && id >= 0),
        ),
      ];
      for (const id of ids) {
        // Permission revocation during capture is an explicit failure, never a
        // partially persisted snapshot or an assumed cached permission grant.
        if (!(await browser.permissions.contains({ permissions: ['tabGroups'] })))
          throw new Error('Group permission changed. Nothing was saved.');
        metadata.set(id, await groups.get(id));
      }
    }
    return snapshotTabs(tabs, metadata, browser.runtime.getURL('/newtab.html'));
  });
}

/** Space contains favorites, never a browser-level set of live tabs. */
export function captureSpaceFavorites(navigation: NavigationItem[]): SessionSnapshot {
  const folders = new Map(
    navigation.filter((item) => item.type === 'folder').map((item) => [item.id, item]),
  );
  const groups = new Map<string, SessionGroup>();
  const tabs = navigation
    .filter((item) => item.type === 'site')
    .sort((a, b) => a.order - b.order)
    .map((item, order) => {
      const tab: SessionTab = {
        url: safeWebUrl(item.url || ''),
        title: item.title,
        pinned: false,
        order,
      };
      if (item.folderId && folders.has(item.folderId)) {
        let group = groups.get(item.folderId);
        if (!group) {
          group = { id: crypto.randomUUID(), title: folders.get(item.folderId)!.title };
          groups.set(item.folderId, group);
        }
        tab.group = group.id;
      }
      return tab;
    });
  if (!tabs.length) throw new Error('This Space has no favorites to save.');
  if (tabs.length > 500) throw new Error('A session can contain at most 500 tabs.');
  return { tabs, groups: [...groups.values()] };
}

export class SessionRestoreError extends Error {
  constructor(
    public readonly opened: number,
    cause: unknown,
  ) {
    super(
      `Restore stopped after opening ${opened} tabs. Your saved session is unchanged. ${cause instanceof Error ? cause.message : ''}`,
    );
    this.name = 'SessionRestoreError';
  }
}

/** UI must obtain explicit confirmation first. Never call from a popup. */
export function restoreSessionTabs(
  tabs: SessionTab[],
  groups: SessionGroup[] = [],
): Promise<{ opened: number; warnings: string[] }> {
  let ordered: SessionTab[];
  try {
    if (!tabs.length || tabs.length > 500) throw new Error('A session must contain 1–500 tabs.');
    // Validate the entire snapshot before requesting access or opening a tab.
    ordered = [...tabs]
      .sort((a, b) => a.order - b.order)
      .map((tab) => ({ ...tab, url: sessionUrl(tab.url) }));
  } catch (error) {
    return Promise.reject(error);
  }
  // A Space-favorites snapshot needs no tabs grant. Ask only for group metadata
  // permission here, synchronously in the confirmation click if it is needed.
  const authorization =
    groups.length && supportsNativeGroups() === true
      ? browser.permissions.request({ permissions: ['tabGroups'] }).catch(() => false)
      : Promise.resolve(false);
  return authorization.then(() => restoreValidatedSession(ordered, groups));
}

async function restoreValidatedSession(
  ordered: SessionTab[],
  groups: SessionGroup[],
): Promise<{ opened: number; warnings: string[] }> {
  const targetWindow = await browser.windows.getCurrent();
  if (targetWindow.id === undefined) throw new Error('The target window is no longer available.');
  const warnings: string[] = [];
  const created: { id: number; group?: string }[] = [];
  let opened = 0;
  try {
    // All opens are in the background; at most ten opens in each batch. Serial
    // creation inside a batch preserves the browser's pinned/unpinned order.
    for (let offset = 0; offset < ordered.length; offset += 10) {
      const batch = ordered.slice(offset, offset + 10);
      for (const tab of batch) {
        const createdTab = await browser.tabs.create({
          ...(tab.url === 'about:newtab' ? {} : { url: tab.url }),
          pinned: tab.pinned,
          active: false,
          windowId: targetWindow.id,
        });
        opened += 1;
        if (createdTab.id !== undefined) created.push({ id: createdTab.id, group: tab.group });
      }
    }
  } catch (error) {
    throw new SessionRestoreError(opened, error);
  }

  if (ordered.some((tab) => tab.group)) {
    const apis = groupApis();
    if (!apis.tabs.group) {
      warnings.push(
        'This browser cannot restore native groups. The pages were restored in order; group information remains in the saved session.',
      );
    } else {
      for (const id of new Set(
        ordered.map((tab) => tab.group).filter((group): group is string => Boolean(group)),
      )) {
        const tabIds = created.filter((item) => item.group === id).map((item) => item.id);
        if (!tabIds.length) continue;
        try {
          const groupId = await apis.tabs.group({ tabIds });
          const metadata = groups.find((group) => group.id === id);
          if (
            metadata &&
            apis.tabGroups &&
            (await browser.permissions.contains({ permissions: ['tabGroups'] }))
          ) {
            await apis.tabGroups.update(groupId, {
              title: metadata.title,
              ...(metadata.color ? { color: metadata.color } : {}),
            });
          } else if (metadata) {
            warnings.push(
              'Group titles/colors require the optional tabGroups permission. Group membership and pages were restored.',
            );
          }
        } catch {
          warnings.push(
            'Some groups could not be restored. Their pages and saved group information remain available.',
          );
        }
      }
    }
  }
  return { opened, warnings: [...new Set(warnings)] };
}
