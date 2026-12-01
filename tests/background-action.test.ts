import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => {
  const chromiumPanel = {
    setPanelBehavior: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    onClosed: { addListener: vi.fn() },
  };
  const firefoxSidebar = {
    toggle: vi.fn(async () => undefined),
    open: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
  const browser = {
    sidePanel: chromiumPanel as typeof chromiumPanel | undefined,
    sidebarAction: undefined as typeof firefoxSidebar | undefined,
    action: { onClicked: { addListener: vi.fn() } },
    runtime: {
      id: 'tabvo-test',
      getURL: vi.fn((path: string) => `chrome-extension://tabvo-test${path}`),
      onMessage: { addListener: vi.fn() },
      sendMessage: vi.fn(async () => undefined),
    },
    tabs: {
      onRemoved: { addListener: vi.fn() },
      onAttached: { addListener: vi.fn() },
      query: vi.fn(),
    },
    commands: { onCommand: { addListener: vi.fn() } },
    windows: {
      onRemoved: { addListener: vi.fn() },
      getLastFocused: vi.fn(),
    },
    storage: { session: { get: vi.fn(), set: vi.fn(), remove: vi.fn() } },
  };
  const repository = { updateNote: vi.fn(), createNote: vi.fn(), createNavigation: vi.fn() };
  const workspace = {
    handleMessage: vi.fn(),
    removeTab: vi.fn(),
    moveTab: vi.fn(),
    open: vi.fn(),
    removeWindow: vi.fn(),
  };
  return { browser, chromiumPanel, firefoxSidebar, repository, workspace };
});
vi.mock('wxt/browser', () => ({ browser: mock.browser }));
vi.mock('wxt/utils/define-background', () => ({
  defineBackground: (main: () => void) => ({ main }),
}));
vi.mock('../src/platform/browser', () => ({ SIDEBAR_REQUEST_PREFIX: 'tabvo:sidebar-request:' }));
vi.mock('../src/platform/workspace', () => ({ createWorkspaceBroker: () => mock.workspace }));
vi.mock('../src/platform/notes', () => ({ createNoteSaveHandler: () => vi.fn() }));
vi.mock('../src/data', () => ({ repository: mock.repository }));

import background from '../entrypoints/background';

beforeEach(() => {
  vi.clearAllMocks();
  mock.browser.sidePanel = mock.chromiumPanel;
  mock.browser.sidebarAction = undefined;
  mock.chromiumPanel.setPanelBehavior.mockResolvedValue(undefined);
  mock.firefoxSidebar.toggle.mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

function expectNoBusinessAction() {
  expect(mock.repository.updateNote).not.toHaveBeenCalled();
  expect(mock.repository.createNote).not.toHaveBeenCalled();
  expect(mock.repository.createNavigation).not.toHaveBeenCalled();
  expect(mock.browser.tabs.query).not.toHaveBeenCalled();
  expect(mock.browser.storage.session.get).not.toHaveBeenCalled();
  expect(mock.browser.storage.session.set).not.toHaveBeenCalled();
  expect(mock.workspace.open).not.toHaveBeenCalled();
}

describe('sidebar-only toolbar action registration', () => {
  it('configures Chromium native toggling on background startup without a second click handler or guessed panel state', () => {
    background.main();
    expect(mock.chromiumPanel.setPanelBehavior).toHaveBeenCalledWith({
      openPanelOnActionClick: true,
    });
    expect(mock.browser.action.onClicked.addListener).not.toHaveBeenCalled();
    expect(mock.chromiumPanel.open).not.toHaveBeenCalled();
    expect(mock.chromiumPanel.close).not.toHaveBeenCalled();
    expect(mock.browser.runtime.onMessage.addListener).toHaveBeenCalledTimes(2);
    expectNoBusinessAction();
  });

  it('invokes Firefox toggle in the toolbar click stack before any asynchronous work and only toggles', () => {
    mock.browser.sidePanel = undefined;
    mock.browser.sidebarAction = mock.firefoxSidebar;
    background.main();
    expect(mock.browser.action.onClicked.addListener).toHaveBeenCalledOnce();
    const click = mock.browser.action.onClicked.addListener.mock.calls[0]![0] as () => void;
    click();
    expect(mock.firefoxSidebar.toggle).toHaveBeenCalledOnce();
    click();
    expect(mock.firefoxSidebar.toggle).toHaveBeenCalledTimes(2);
    expect(mock.firefoxSidebar.open).not.toHaveBeenCalled();
    expect(mock.firefoxSidebar.close).not.toHaveBeenCalled();
    expect(mock.chromiumPanel.setPanelBehavior).not.toHaveBeenCalled();
    expectNoBusinessAction();
  });

  it('reports a rejected native configuration without losing the other background handlers', async () => {
    const error = new Error('side panel unavailable');
    mock.chromiumPanel.setPanelBehavior.mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    background.main();
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith(
        'Unable to configure the Tabvo sidebar toolbar action.',
        error,
      ),
    );
    expect(mock.browser.runtime.onMessage.addListener).toHaveBeenCalledTimes(2);
    expect(mock.browser.commands.onCommand.addListener).toHaveBeenCalledOnce();
    expectNoBusinessAction();
  });

  it('handles a rejected Firefox toggle without querying state or creating records', async () => {
    mock.browser.sidePanel = undefined;
    mock.browser.sidebarAction = mock.firefoxSidebar;
    const error = new Error('gesture rejected');
    mock.firefoxSidebar.toggle.mockRejectedValueOnce(error);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    background.main();
    const click = mock.browser.action.onClicked.addListener.mock.calls[0]![0] as () => void;
    click();
    await vi.waitFor(() =>
      expect(log).toHaveBeenCalledWith('Unable to toggle the Tabvo sidebar.', error),
    );
    expectNoBusinessAction();
  });
});
