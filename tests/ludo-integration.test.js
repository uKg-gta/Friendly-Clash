import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createRouter } from '../apps/web/src/app/router.js';
import { createLudoPage } from '../apps/web/src/features/games/ludo/ludo-page.js';

test('the app router recognizes the Ludo destination', async () => {
  let navigated = null;
  const originalWindow = globalThis.window;
  const originalHistory = globalThis.history;
  globalThis.window = { addEventListener() {} };
  globalThis.history = { replaceState(_state, _title, url) { navigated = url; } };
  try {
    const router = createRouter({ onNavigate(page) { navigated = page; } });
    router.navigate('ludo');
    assert.equal(navigated, 'ludo');
  } finally {
    globalThis.window = originalWindow;
    globalThis.history = originalHistory;
  }
});

test('the Ludo page module resolves to the deployed game document', async () => {
  assert.equal(typeof createLudoPage, 'function');
  const gameDocument = new URL('../../../../ludo/index.html', new URL('../apps/web/src/features/games/ludo/ludo-page.js', import.meta.url));
  await access(gameDocument);
});
