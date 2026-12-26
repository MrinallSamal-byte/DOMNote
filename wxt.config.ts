import { defineConfig } from 'wxt';

// The test build may ask for every address, so pictures work without a real icon click.
// The release build must never contain it: tests/ext/manifest.spec.ts checks both.
const testBuild = process.env.DOMNOTE_TEST === '1';

const localHosts = [
  'http://localhost/*',
  'https://localhost/*',
  'http://127.0.0.1/*',
  'https://127.0.0.1/*',
];

export default defineConfig({
  outDir: testBuild ? '.output-test' : '.output',
  vite: () => ({
    define: { __DOMNOTE_TEST__: JSON.stringify(testBuild) },
  }),
  manifest: {
    name: 'DOMNote',
    description:
      'Point at parts of your website, write what should change, hand it all to your AI.',
    minimum_chrome_version: '141',
    permissions: ['activeTab', 'scripting', 'sidePanel', 'storage', 'unlimitedStorage'],
    host_permissions: testBuild ? [...localHosts, '<all_urls>'] : localHosts,
    optional_host_permissions: ['http://*/*', 'https://*/*'],
    action: { default_title: 'DOMNote' },
    // The same as clicking the icon, for the keyboard.
    // Not with Shift: that would fire while the keys for picking are held.
    commands: { _execute_action: { suggested_key: { default: 'Alt+N' } } },
  },
});
