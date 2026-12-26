// The release build asks for no more than the design says, and holds nothing of the test build.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const read = (dir: string) =>
  JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Record<string, unknown>;

const scripts = (dir: string): string =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');

test('the release manifest has exactly the planned permissions', () => {
  const manifest = read('.output/chrome-mv3');
  expect(manifest.permissions).toEqual([
    'activeTab',
    'scripting',
    'sidePanel',
    'storage',
    'unlimitedStorage',
  ]);
  expect(manifest.host_permissions).toEqual([
    'http://localhost/*',
    'https://localhost/*',
    'http://127.0.0.1/*',
    'https://127.0.0.1/*',
  ]);
  expect(manifest.optional_host_permissions).toEqual(['http://*/*', 'https://*/*']);
  expect(manifest.minimum_chrome_version).toBe('141');
  expect(manifest.content_scripts).toBeUndefined();
  // Alt+Shift+D does what the icon does. Pressing it for real is a check by hand.
  expect(manifest.commands).toEqual({
    _execute_action: { suggested_key: { default: 'Alt+Shift+D' } },
  });
  expect(JSON.stringify(manifest)).not.toContain('<all_urls>');
});

test('the test-only start exists in the test build and nowhere else', () => {
  expect(scripts('.output-test/chrome-mv3')).toContain('test/start');
  expect(scripts('.output/chrome-mv3')).not.toContain('test/start');
});
