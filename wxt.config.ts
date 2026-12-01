import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { createManifest } from './src/platform/manifest';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  alias: { '@app': fileURLToPath(new URL('./src', import.meta.url)) },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifestVersion: 3,
  manifest: ({ browser }) => createManifest(browser),
  zip: {
    includeSources: [
      'src/**',
      'entrypoints/**',
      'public/**',
      'tests/**',
      'scripts/**',
      'docs/**',
      'assets/**',
      'Tabvo.fig',
      'README.md',
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      '*.ts',
      '.prettierrc.json',
      '.gitignore',
    ],
    excludeSources: ['.design/**', 'test-results/**', 'node_modules/**', '.output/**', '.wxt/**'],
  },
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      // Keep browser-only fields out of the other package even if a WXT module
      // contributes them. The built manifests are also covered by verification.
      if (wxt.config.browser === 'firefox') {
        delete manifest.side_panel;
        delete manifest.minimum_chrome_version;
        manifest.sidebar_action = {
          ...manifest.sidebar_action,
          default_panel: 'sidepanel.html',
          default_title: 'Tabvo',
          default_icon: 'icon/32.png',
          open_at_install: true,
        };
        manifest.permissions = manifest.permissions?.filter(
          (permission) => permission !== 'sidePanel' && permission !== 'favicon',
        );
      } else {
        delete manifest.browser_specific_settings;
        delete manifest.sidebar_action;
      }
    },
  },
});
