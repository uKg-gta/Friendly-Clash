import assert from 'node:assert/strict';
import test from 'node:test';
import { createThreeRenderer } from '../src/features/rooms/createThreeRenderer.js';
import { getLudoBoardMode } from '../src/features/rooms/ludoBoardMode.js';

const WEBGL1_GLOBAL = 'WebGLRenderingContext';

function restoreGlobal(descriptor) {
  if (descriptor) Object.defineProperty(globalThis, WEBGL1_GLOBAL, descriptor);
  else Reflect.deleteProperty(globalThis, WEBGL1_GLOBAL);
}

test('createThreeRenderer bypasses Expo GL WebGL2 inheritance check and restores the global on success', (t) => {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, WEBGL1_GLOBAL);
  t.after(() => restoreGlobal(previousDescriptor));

  class FakeWebGLRenderingContext {}
  class FakeWebGL2RenderingContext extends FakeWebGLRenderingContext {}
  const fakeDescriptor = {
    configurable: true,
    enumerable: true,
    writable: true,
    value: FakeWebGLRenderingContext,
  };
  Object.defineProperty(globalThis, WEBGL1_GLOBAL, fakeDescriptor);

  const context = new FakeWebGL2RenderingContext();
  assert.ok(context instanceof FakeWebGLRenderingContext);

  const canvasAdapter = { width: 1, height: 1 };
  class FakeWebGLRenderer {
    constructor(parameters) {
      assert.equal(typeof globalThis[WEBGL1_GLOBAL], 'undefined');
      const rejectedAsWebGL1 =
        typeof globalThis[WEBGL1_GLOBAL] !== 'undefined' && parameters.context instanceof globalThis[WEBGL1_GLOBAL];
      assert.equal(rejectedAsWebGL1, false);
      this.parameters = parameters;
    }
  }

  const renderer = createThreeRenderer(context, canvasAdapter, FakeWebGLRenderer);
  assert.ok(renderer instanceof FakeWebGLRenderer);
  assert.equal(renderer.parameters.context, context);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, WEBGL1_GLOBAL), fakeDescriptor);
});

test('createThreeRenderer restores the global when the renderer constructor throws', (t) => {
  const previousDescriptor = Object.getOwnPropertyDescriptor(globalThis, WEBGL1_GLOBAL);
  t.after(() => restoreGlobal(previousDescriptor));

  class FakeWebGLRenderingContext {}
  const fakeDescriptor = {
    configurable: true,
    enumerable: false,
    writable: true,
    value: FakeWebGLRenderingContext,
  };
  Object.defineProperty(globalThis, WEBGL1_GLOBAL, fakeDescriptor);

  class ThrowingRenderer {
    constructor() {
      assert.equal(typeof globalThis[WEBGL1_GLOBAL], 'undefined');
      throw new Error('fake renderer failure');
    }
  }

  assert.throws(() => createThreeRenderer({}, {}, ThrowingRenderer), /fake renderer failure/);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, WEBGL1_GLOBAL), fakeDescriptor);
});

test('Ludo defaults to 2D, allows opt-in 3D, and falls back to 2D after a scene error', () => {
  assert.equal(getLudoBoardMode(null), '2d-fallback');
  assert.equal(getLudoBoardMode(undefined), '2d-fallback');
  assert.equal(getLudoBoardMode(null, false), '2d-fallback');
  assert.equal(getLudoBoardMode(null, true), '3d');
  assert.equal(getLudoBoardMode(undefined, true), '3d');
  assert.equal(getLudoBoardMode(new Error('renderer failed'), true), '2d-fallback');
});
