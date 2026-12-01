import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { SIDEBAR_REQUEST_PREFIX, type OptionalPanelApis } from '../src/platform/browser';
import { createNoteSaveHandler } from '../src/platform/notes';
import { repository } from '../src/data';
import { createWorkspaceBroker } from '../src/platform/workspace';

export default defineBackground(() => {
  const panels = browser as unknown as OptionalPanelApis;
  const panel = panels.sidePanel;
  if (panel?.setPanelBehavior) {
    // Chromium owns the actual open/closed state and toggles natively on action clicks.
    void panel.setPanelBehavior({ openPanelOnActionClick: true }).catch((error) => {
      console.error('Unable to configure the Tabvo sidebar toolbar action.', error);
    });
  } else {
    const toggleSidebar = panels.sidebarAction?.toggle?.bind(panels.sidebarAction);
    if (toggleSidebar)
      browser.action.onClicked.addListener(() => {
        // Call before any await so Firefox retains the toolbar's user gesture.
        void toggleSidebar().catch((error) => {
          console.error('Unable to toggle the Tabvo sidebar.', error);
        });
      });
  }
  const workspace = createWorkspaceBroker();
  browser.runtime.onMessage.addListener(workspace.handleMessage);
  browser.tabs.onRemoved.addListener((tabId) => {
    void workspace.removeTab(tabId).catch(() => undefined);
  });
  browser.tabs.onAttached.addListener((tabId, info) => {
    void workspace.moveTab(tabId, info.newWindowId).catch(() => undefined);
  });
  // Register synchronously on every service-worker/event-page startup. P0 has
  // no timer, network task or business-data cache. Small note writes are owned
  // by the message event so closing an editor cannot cancel an accepted save.
  browser.runtime.onMessage.addListener(
    createNoteSaveHandler(
      (noteId, patch) => repository.updateNote(noteId, patch),
      browser.runtime.id,
      browser.runtime.getURL('/'),
    ),
  );

  browser.commands.onCommand.addListener((command) => {
    if (command === 'open-workspace') {
      void browser.windows
        .getLastFocused({ windowTypes: ['normal'] })
        .then((window) => {
          if (window.id !== undefined) return workspace.open({ kind: 'home' }, window.id);
        })
        .catch(() => undefined);
    }
  });

  // Available in newer Chromium builds only; older builds discard the sidebar
  // document on close, whose host starts in favorites on its next mount.
  panel?.onClosed?.addListener(({ windowId }) => {
    const createdAt = Date.now();
    const key = `${SIDEBAR_REQUEST_PREFIX}${windowId}`;
    void browser.storage.session
      .get(key)
      .then((items) => {
        const pending = items[key] as { createdAt?: number } | undefined;
        if ((pending?.createdAt ?? 0) <= createdAt) return browser.storage.session.remove(key);
      })
      .catch(() => undefined);
    void browser.runtime
      .sendMessage({ type: 'tabvo:sidebar-reset', windowId, createdAt })
      .catch(() => undefined);
  });

  browser.windows.onRemoved.addListener((windowId) => {
    void browser.storage.session.remove(`${SIDEBAR_REQUEST_PREFIX}${windowId}`);
    void workspace.removeWindow(windowId).catch(() => undefined);
  });
});
