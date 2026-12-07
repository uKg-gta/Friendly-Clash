import * as THREE from 'three';

const WEBGL1_GLOBAL = 'WebGLRenderingContext';

/**
 * Hide Expo GL's WebGL1 compatibility global only for Three's synchronous
 * renderer constructor. The original global property descriptor is restored
 * even when renderer construction throws.
 *
 * The optional constructor parameter is exposed for deterministic unit tests.
 *
 * @param {WebGLRenderingContext | WebGL2RenderingContext} gl
 * @param {HTMLCanvasElement} canvasAdapter
 * @param {new (parameters: THREE.WebGLRendererParameters) => THREE.WebGLRenderer} [RendererConstructor]
 * @returns {THREE.WebGLRenderer}
 */
export function createThreeRenderer(gl, canvasAdapter, RendererConstructor = THREE.WebGLRenderer) {
  const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, WEBGL1_GLOBAL);

  try {
    if (originalDescriptor && !originalDescriptor.configurable && !originalDescriptor.writable) {
      throw new Error('WebGLRenderingContext is not writable; cannot apply the scoped WebGL2 compatibility check.');
    }

    Object.defineProperty(globalThis, WEBGL1_GLOBAL, {
      configurable: originalDescriptor?.configurable ?? true,
      enumerable: originalDescriptor?.enumerable ?? true,
      writable: true,
      value: undefined,
    });

    return new RendererConstructor({
      canvas: canvasAdapter,
      context: gl,
      antialias: true,
      alpha: false,
    });
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(globalThis, WEBGL1_GLOBAL, originalDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, WEBGL1_GLOBAL);
    }
  }
}
