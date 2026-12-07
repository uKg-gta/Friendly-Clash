import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { URL } from 'node:url';

test('Hermes compatibility installs no-op finalizers and strong WeakRef fallback only when absent', async () => {
  const source = await readFile(new URL('../src/lib/hermes-polyfills.js', import.meta.url), 'utf8');
  const context = vm.createContext();
  vm.runInContext(
    `
    globalThis.FinalizationRegistry = undefined;
    globalThis.WeakRef = undefined;
    globalThis.window = undefined;
    globalThis.document = undefined;
    globalThis.ImageBitmap = undefined;
    globalThis.OffscreenCanvas = undefined;
  `,
    context,
  );
  vm.runInContext(source, context);
  assert.equal(vm.runInContext('typeof FinalizationRegistry', context), 'function');
  assert.equal(vm.runInContext('typeof WeakRef', context), 'function');
  assert.equal(vm.runInContext('typeof window', context), 'undefined');
  assert.equal(vm.runInContext('typeof document', context), 'undefined');
  assert.equal(vm.runInContext('typeof ImageBitmap', context), 'undefined');
  assert.equal(vm.runInContext('typeof OffscreenCanvas', context), 'undefined');
  assert.equal(
    vm.runInContext(
      `
    const value = {};
    const ref = new WeakRef(value);
    ref.deref() === value && (new FinalizationRegistry(() => {}).register(value, 1), true);
  `,
      context,
    ),
    true,
  );
});
