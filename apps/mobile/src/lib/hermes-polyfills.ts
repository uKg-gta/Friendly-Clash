/**
 * Hermes compatibility for Three.js r187 on the Expo GL path.
 * These fallbacks intentionally do not perform garbage-collection cleanup.
 * Scene disposal explicitly releases Three.js geometry, materials and renderer resources.
 */
type FinalizerCallback = (heldValue: unknown) => void;

if (typeof globalThis.FinalizationRegistry === 'undefined') {
  class NoopFinalizationRegistry {
    constructor(_callback: FinalizerCallback) {}
    register(_target: object, _heldValue: unknown, _unregisterToken?: object): void {}
    unregister(_unregisterToken: object): boolean { return false; }
  }
  Object.defineProperty(globalThis, 'FinalizationRegistry', {
    configurable: true, writable: true, value: NoopFinalizationRegistry,
  });
}

if (typeof globalThis.WeakRef === 'undefined') {
  class StrongRef<T extends object> {
    private readonly target: T;
    constructor(target: T) { this.target = target; }
    deref(): T { return this.target; }
  }
  Object.defineProperty(globalThis, 'WeakRef', {
    configurable: true, writable: true, value: StrongRef,
  });
}
