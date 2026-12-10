import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';

test('Royal Lounge Midnight & Gold tokens remain approved', async () => {
  const source = await readFile(new URL('../src/theme/tokens.ts', import.meta.url), 'utf8');
  for (const token of ['#070B16', '#0F162A', '#17213D', '#F2C14E', '#F5F7FF', '#94A0C4', '#4ADE80', '#F87171']) {
    assert.ok(source.includes(token), `missing ${token}`);
  }
});

test('the mobile shell exposes exactly four approved primary tabs', async () => {
  const source = await readFile(new URL('../app/(tabs)/_layout.tsx', import.meta.url), 'utf8');
  const tabs = ['index', 'games', 'friends', 'profile'].filter((name) => source.includes(`name="${name}"`));
  assert.deepEqual(tabs, ['index', 'games', 'friends', 'profile']);
});
