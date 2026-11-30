/** P0's permission set is deliberately smaller than the later-phase roadmap. */
export function createManifest(target: string) {
  const firefox = target === 'firefox';
  return {
    name: 'Tabvo',
    description: 'A private, local-first sidebar and new-tab workspace.',
    version: '0.1.0',
    permissions: firefox
      ? ['storage', 'activeTab', 'search']
      : ['storage', 'activeTab', 'search', 'sidePanel'],
    optional_permissions: ['tabs', 'tabGroups'],
    // No host grants, remote scripts, telemetry, or privileged content scripts.
    host_permissions: [],
    content_security_policy: {
      extension_pages:
        "script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'",
    },
    icons: {
      16: 'icon/16.png',
      32: 'icon/32.png',
      48: 'icon/48.png',
      128: 'icon/128.png',
    },
    action: {
      default_title: 'Tabvo · Quick add',
      default_popup: 'popup.html',
      default_icon: { 16: 'icon/16.png', 32: 'icon/32.png' },
    },
    chrome_url_overrides: { newtab: 'newtab.html' },
    commands: {
      'open-workspace': {
        suggested_key: { default: 'Ctrl+Shift+Y', mac: 'Command+Shift+Y' },
        description: 'Open Tabvo workspace',
      },
    },
    ...(firefox
      ? {
          browser_specific_settings: {
            gecko: {
              id: 'tabvo@tabvo.local',
              strict_min_version: '121.0',
              data_collection_permissions: { required: ['none'] },
            },
          },
          sidebar_action: {
            default_panel: 'sidepanel.html',
            default_title: 'Tabvo',
            default_icon: 'icon/32.png',
            open_at_install: true,
          },
        }
      : {
          minimum_chrome_version: '116',
          side_panel: { default_path: 'sidepanel.html' },
        }),
  };
}
