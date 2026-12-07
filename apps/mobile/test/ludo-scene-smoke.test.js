import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createThreeRenderer } from '../src/features/rooms/createThreeRenderer.js';
import {
  createDieFaceDataTexture,
  createMidnightBackdropDataTexture,
} from '../src/features/rooms/ludoSceneTextures.js';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const scenePath = resolve(here, '../src/features/rooms/LudoScene3D.tsx');

test('native Ludo scene assets smoke-test with stub GL and no browser canvas globals', async (t) => {
  const keys = ['document', 'window', 'HTMLCanvasElement', 'OffscreenCanvas', 'canvas'];
  const descriptors = new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const key of keys) {
      const descriptor = descriptors.get(key);
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  for (const key of keys) Reflect.deleteProperty(globalThis, key);

  const sceneSource = await readFile(scenePath, 'utf8');
  assert.doesNotMatch(sceneSource, /document\.createElement|new THREE\.CanvasTexture|window\./);
  assert.match(sceneSource, /createDieFaceDataTexture/);
  assert.match(sceneSource, /createMidnightBackdropDataTexture/);

  const glStub = { drawingBufferWidth: 64, drawingBufferHeight: 64 };
  const canvasAdapter = {
    width: 64,
    height: 64,
    clientWidth: 64,
    clientHeight: 64,
    style: {},
    addEventListener() {},
    removeEventListener() {},
    getContext: () => glStub,
  };
  class StubRenderer {
    constructor(parameters) {
      assert.equal(parameters.context, glStub);
      assert.equal(parameters.canvas, canvasAdapter);
      assert.equal(parameters.alpha, false);
    }
  }
  const renderer = createThreeRenderer(glStub, canvasAdapter, StubRenderer);
  assert.ok(renderer instanceof StubRenderer);

  const face = createDieFaceDataTexture(6, 32);
  const backdrop = createMidnightBackdropDataTexture(32);
  assert.ok(face instanceof THREE.DataTexture);
  assert.ok(backdrop instanceof THREE.DataTexture);
  assert.equal(face.image.width, 32);
  assert.equal(backdrop.image.height, 32);
  assert.equal(face.image.data.length, 32 * 32 * 4);
  assert.equal(backdrop.image.data.length, 32 * 32 * 4);
  assert.equal(face.image.data[3], 255);
  assert.equal(backdrop.image.data[3], 255);
  face.dispose();
  backdrop.dispose();
});

test('die texture rejects values outside the server die range', () => {
  assert.throws(() => createDieFaceDataTexture(0, 16), /integer from 1 to 6/);
  assert.throws(() => createDieFaceDataTexture(7, 16), /integer from 1 to 6/);
});
