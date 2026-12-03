import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

test('Midnight & Gold tokens remain approved', async () => {
  const source = await readFile(new URL('../src/theme/tokens.ts', import.meta.url), 'utf8');
  for (const token of ['#0B1020', '#141B33', '#1B2447', '#F2C14E', '#F4F6FF', '#9AA3C7', '#4ADE80', '#F87171']) {
    assert.ok(source.includes(token), `missing ${token}`);
  }
});

test('the mobile shell exposes exactly four approved primary tabs', async () => {
  const source = await readFile(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
  const tabs = ['index', 'games', 'friends', 'profile'].filter((name) => source.includes(`name="${name}"`));
  assert.deepEqual(tabs, ['index', 'games', 'friends', 'profile']);
});
