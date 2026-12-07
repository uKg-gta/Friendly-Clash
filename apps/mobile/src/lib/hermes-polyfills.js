/**
 * Three.js r187 compatibility for Hermes runtimes without weak references.
 * Fallbacks intentionally disable GC-based cleanup; LudoScene3D.dispose()
 * explicitly disposes geometry, materials and the WebGL renderer.
 */
if (typeof globalThis.FinalizationRegistry === 'undefined') {
  class NoopFinalizationRegistry {
    constructor(_callback) {}
    register(_target, _heldValue, _unregisterToken) {}
    unregister(_unregisterToken) { return false; }
  }
  Object.defineProperty(globalThis, 'FinalizationRegistry', {
    configurable: true, writable: true, value: NoopFinalizationRegistry,
  });
}

if (typeof globalThis.WeakRef === 'undefined') {
  class StrongRef {
    constructor(target) { this.target = target; }
    deref() { return this.target; }
  }
  Object.defineProperty(globalThis, 'WeakRef', {
    configurable: true, writable: true, value: StrongRef,
  });
}
