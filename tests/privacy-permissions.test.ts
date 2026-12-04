import { describe, expect, it } from 'vitest';
import { summarizePrivacyPermissions } from '../src/components/dialogs/privacy-permissions';

describe('privacy permission summary', () => {
  it.each([
    ['Firefox', ['storage', 'activeTab', 'search']],
    ['Chromium', ['storage', 'activeTab', 'search', 'sidePanel', 'favicon']],
  ] as const)(
    'does not present %s activeTab as a granted tabs capability',
    (_browser, permissions) => {
      const summary = summarizePrivacyPermissions({ permissions, origins: [] });
      expect(summary.permissions.some((permission) => permission.id === 'activeTab')).toBe(true);
      expect(summary.tabInformationAllowed).toBe(false);
    },
  );

  it.each([
    ['minimal grant', ['tabs']],
    ['Firefox', ['tabs', 'storage', 'activeTab', 'search']],
    ['Chromium', ['storage', 'sidePanel', 'favicon', 'search', 'tabs', 'activeTab']],
  ] as const)(
    'recognizes an explicit tabs grant independently of %s core permissions',
    (_browser, permissions) => {
      expect(summarizePrivacyPermissions({ permissions, origins: [] }).tabInformationAllowed).toBe(
        true,
      );
    },
  );

  it('preserves broad and wildcard host scopes exactly while removing duplicate entries', () => {
    const scopes = [
      '<all_urls>',
      '*://*.example.com/*',
      'https://private.example.org/*',
      'file:///*',
    ];
    const summary = summarizePrivacyPermissions({
      permissions: ['activeTab'],
      origins: [scopes[0]!, scopes[1]!, scopes[0]!, scopes[2]!, scopes[3]!, scopes[1]!],
    });
    expect(summary.origins).toHaveLength(scopes.length);
    expect(new Set(summary.origins)).toEqual(new Set(scopes));
    expect(summary.tabInformationAllowed).toBe(false);
  });

  it('keeps unknown permission IDs visible and leaves the supplied grants unchanged', () => {
    const unknown = ['experimental-page-context', 'vendor-specific-capability'];
    const input = Object.freeze({
      permissions: Object.freeze([
        'storage',
        unknown[0]!,
        'tabs',
        unknown[1]!,
        unknown[0]!,
        'tabs',
      ]),
      origins: Object.freeze(['<all_urls>', '<all_urls>', '*://*.example.com/*']),
    });
    const before = structuredClone(input);
    const summary = summarizePrivacyPermissions(input);
    expect(summary.permissions.map((permission) => permission.id)).toEqual([
      'storage',
      unknown[0],
      'tabs',
      unknown[1],
    ]);
    for (const id of unknown) {
      const permission = summary.permissions.find((entry) => entry.id === id);
      expect(permission).toBeDefined();
      expect(permission!.title['zh-CN']).toBe(id);
      expect(permission!.title.en).toBe(id);
    }
    summary.origins.push('https://result-only.example/*');
    summary.permissions.pop();
    expect(input).toEqual(before);
  });
});
