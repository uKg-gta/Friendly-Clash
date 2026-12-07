/**
 * Three.js r187 compatibility for Hermes runtimes without weak references.
 * Fallbacks intentionally disable GC-based cleanup; LudoScene3D.dispose()
 * explicitly disposes geometry, materials and the WebGL renderer.
 */
if (typeof globalThis.FinalizationRegistry === 'undefined') {
  class NoopFinalizationRegistry {
    // The native API accepts arguments; this fallback intentionally ignores them.
    constructor() {}
    register() {}
    unregister() {
      return false;
    }
  }
  Object.defineProperty(globalThis, 'FinalizationRegistry', {
    configurable: true,
    writable: true,
    value: NoopFinalizationRegistry,
  });
}

if (typeof globalThis.WeakRef === 'undefined') {
  class StrongRef {
    constructor(target) {
      this.target = target;
    }
    deref() {
      return this.target;
    }
  }
  Object.defineProperty(globalThis, 'WeakRef', {
    configurable: true,
    writable: true,
    value: StrongRef,
  });
}
