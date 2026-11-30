import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { createRouter } from '../apps/web/src/app/router.js';
import { createLudoPage } from '../apps/web/src/features/games/ludo/ludo-page.js';

test('the app router restores an existing deep link and supports browser back/forward', () => {
  const originalWindow = globalThis.window;
  const originalHistory = globalThis.history;
  const listeners = {};
  const location = { hash: '#ludo' };
  const navigated = [];
  const pushed = [];

  globalThis.window = {
    location,
    addEventListener(type, callback) { listeners[type] = callback; }
  };
  globalThis.history = {
    pushState(_state, _title, url) {
      pushed.push(url);
      location.hash = url;
    }
  };

  try {
    const router = createRouter({ onNavigate: (page) => navigated.push(page) });
    router.start();
    assert.deepEqual(navigated, ['ludo']);

    router.navigate('games');
    assert.deepEqual(pushed, ['#games']);
    assert.deepEqual(navigated, ['ludo', 'games']);

    location.hash = '#ludo';
    listeners.popstate();
    listeners.hashchange();
    assert.deepEqual(navigated, ['ludo', 'games', 'ludo']);
  } finally {
    globalThis.window = originalWindow;
    globalThis.history = originalHistory;
  }
});

test('the router safely falls back to Home for an unknown deep link', () => {
  const originalWindow = globalThis.window;
  const listeners = {};
  globalThis.window = {
    location: { hash: '#unknown' },
    addEventListener(type, callback) { listeners[type] = callback; }
  };
  try {
    const navigated = [];
    createRouter({ onNavigate: (page) => navigated.push(page) }).start();
    assert.deepEqual(navigated, ['home']);
  } finally {
    globalThis.window = originalWindow;
  }
});

test('the Ludo page module resolves to the deployed game document', async () => {
  assert.equal(typeof createLudoPage, 'function');
  const gameDocument = new URL('../../../../ludo/index.html', new URL('../apps/web/src/features/games/ludo/ludo-page.js', import.meta.url));
  await access(gameDocument);
});

test('apps/web/ludo is the only maintained Ludo implementation', async () => {
  const deployedDocument = new URL('../apps/web/ludo/index.html', import.meta.url);
  const retiredPrototypeDocument = new URL('../prototype/ludo/index.html', import.meta.url);
  await access(deployedDocument);
  await assert.rejects(access(retiredPrototypeDocument), { code: 'ENOENT' });
});
