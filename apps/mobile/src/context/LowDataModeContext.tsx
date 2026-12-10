import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';

const LOW_DATA_MODE_KEY = 'fc_low_data_mode_v1';

type LowDataModeValue = {
  lowDataMode: boolean;
  setLowDataMode: (enabled: boolean) => Promise<void>;
  refreshIntervalMs: number;
};

const LowDataModeContext = createContext<LowDataModeValue>({
  lowDataMode: false,
  setLowDataMode: async () => undefined,
  refreshIntervalMs: 20_000,
});

export function LowDataModeProvider({ children }: { children: ReactNode }) {
  const [lowDataMode, setLowDataModeState] = useState(false);

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(LOW_DATA_MODE_KEY)
      .then((stored) => {
        if (active && stored === '1') setLowDataModeState(true);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const setLowDataMode = useCallback(async (enabled: boolean) => {
    setLowDataModeState(enabled);
    try {
      await SecureStore.setItemAsync(LOW_DATA_MODE_KEY, enabled ? '1' : '0');
    } catch {
      // Best-effort local persistence.
    }
  }, []);

  const value = useMemo<LowDataModeValue>(
    () => ({
      lowDataMode,
      setLowDataMode,
      refreshIntervalMs: lowDataMode ? 60_000 : 20_000,
    }),
    [lowDataMode, setLowDataMode],
  );

  return <LowDataModeContext.Provider value={value}>{children}</LowDataModeContext.Provider>;
}

export function useLowDataMode() {
  return useContext(LowDataModeContext);
}
