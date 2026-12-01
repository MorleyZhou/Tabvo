import assert from 'node:assert/strict';
import { readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const report = [];
const supportedTargets = ['chrome', 'edge', 'firefox'];
const requestedTargets = process.argv.slice(2);
const targets = requestedTargets.length ? [...new Set(requestedTargets)] : supportedTargets;
assert.ok(
  targets.every((target) => supportedTargets.includes(target)),
  'Unknown browser target',
);
for (const target of targets) {
  const root = resolve(`.output/${target}-mv3`);
  const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
  const firefox = target === 'firefox';
  assert.equal(manifest.name, 'Tabvo');
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(
    new Set(manifest.permissions),
    new Set(
      firefox
        ? ['storage', 'activeTab', 'search']
        : ['storage', 'activeTab', 'search', 'sidePanel', 'favicon'],
    ),
  );
  assert.deepEqual(manifest.host_permissions, []);
  assert.deepEqual(new Set(manifest.optional_permissions), new Set(['tabs']));
  assert.equal(manifest.chrome_url_overrides.newtab, 'newtab.html');
  assert.equal(manifest.action.default_popup, undefined);
  assert.equal(manifest.action.default_title, 'Tabvo · Sidebar');
  assert.equal(await stat(resolve(root, 'popup.html')).catch(() => undefined), undefined);
  assert.ok(Object.keys(manifest.commands).length <= 4);
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.doesNotMatch(manifest.content_security_policy.extension_pages, /unsafe-eval|https?:/);
  if (firefox) {
    assert.deepEqual(manifest.background.scripts, ['background.js']);
    assert.equal(manifest.background.service_worker, undefined);
    assert.equal(manifest.side_panel, undefined);
    assert.equal(manifest.sidebar_action.default_panel, 'sidepanel.html');
    assert.equal(manifest.sidebar_action.open_at_install, true);
    assert.equal(manifest.browser_specific_settings.gecko.id, 'tabvo@tabvo.local');
  } else {
    assert.equal(manifest.background.service_worker, 'background.js');
    assert.equal(manifest.background.scripts, undefined);
    assert.equal(manifest.browser_specific_settings, undefined);
    assert.equal(manifest.sidebar_action, undefined);
    assert.equal(manifest.side_panel.default_path, 'sidepanel.html');
    assert.equal(manifest.minimum_chrome_version, '116');
  }
  for (const path of [
    'newtab.html',
    'sidepanel.html',
    'options.html',
    'background.js',
    'icons/site-placeholder.png',
    'icons/site-placeholder-dark.png',
    ...Object.values(manifest.icons),
  ]) {
    assert.ok((await stat(resolve(root, path))).size > 0, `${target}: missing ${path}`);
  }
  for (const asset of [
    'tabvo-symbol.svg',
    'tabvo-symbol-reversed.svg',
    'tabvo-wordmark.svg',
    'tabvo-logo-horizontal.svg',
  ]) {
    const original = await readFile(resolve('assets', asset));
    const packaged = await readFile(resolve(root, 'brand', asset));
    assert.equal(
      createHash('sha256').update(packaged).digest('hex'),
      createHash('sha256').update(original).digest('hex'),
      `${target}: brand asset changed`,
    );
  }
  report.push({
    target,
    manifestVersion: manifest.manifest_version,
    permissions: manifest.permissions,
    background: manifest.background,
    verified: true,
  });
  console.log(
    `PASS ${target} packaged manifest, entrypoints, permissions and original brand assets`,
  );
}
await mkdir('test-results', { recursive: true });
await writeFile('test-results/builds.json', JSON.stringify(report, null, 2));
