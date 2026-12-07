import { saveCrashRecord } from './diagnostics';

type NativeGlobalErrorUtils = {
  getGlobalHandler?: () => (error: Error, isFatal?: boolean) => void;
  setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
};

type GuardedGlobal = typeof globalThis & {
  ErrorUtils?: NativeGlobalErrorUtils;
  __friendlyClashGlobalErrorHandlerInstalled__?: boolean;
};

const guardedGlobal = globalThis as GuardedGlobal;
const nativeErrorUtils = guardedGlobal.ErrorUtils;

if (nativeErrorUtils?.setGlobalHandler && !guardedGlobal.__friendlyClashGlobalErrorHandlerInstalled__) {
  const defaultHandler = nativeErrorUtils.getGlobalHandler?.();
  nativeErrorUtils.setGlobalHandler((error, isFatal) => {
    // Start persisting immediately, but do not block or replace React Native's fatal handler.
    void saveCrashRecord({
      message: error?.message ?? String(error),
      stack: error?.stack ?? null,
      timestamp: new Date().toISOString(),
      isFatal: Boolean(isFatal),
    }).catch(() => undefined);
    defaultHandler?.(error, isFatal);
  });
  guardedGlobal.__friendlyClashGlobalErrorHandlerInstalled__ = true;
}
