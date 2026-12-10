import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

const ACTIVITY_HEARTBEAT_MS = 45_000;
const BASE_RETRY_MS = 2_000;
const MAX_RETRY_MS = 15_000;

export function useOwnPresence(userId: string | undefined, accessToken?: string) {
  useEffect(() => {
    if (!userId) return undefined;

    let disposed = false;
    let subscribed = false;
    let appActive = AppState.currentState === 'active';
    let channel: RealtimeChannel | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryAttempt = 0;

    const touchActivity = () => {
      if (disposed || !appActive) return;
      void supabase.rpc('touch_my_activity', { p_activity_status: 'online' });
    };

    const track = async () => {
      if (disposed || !subscribed || !appActive || !channel) return;
      try {
        await channel.track({ userId, onlineAt: new Date().toISOString() });
      } catch {
        // Ignore transient track failures; heartbeat still updates last_seen_at.
      }
      touchActivity();
    };

    const clearRetryTimer = () => {
      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || retryTimer !== null) return;
      const delay = Math.min(BASE_RETRY_MS * 2 ** Math.min(retryAttempt, 3), MAX_RETRY_MS);
      retryAttempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (!disposed) void connectChannel();
      }, delay);
    };

    const connectChannel = async () => {
      if (disposed) return;
      if (channel) {
        const prev = channel;
        channel = null;
        subscribed = false;
        void supabase.removeChannel(prev).catch(() => undefined);
      }

      try {
        const token = accessToken ?? (await supabase.auth.getSession()).data.session?.access_token;
        if (token) await supabase.realtime.setAuth(token);
      } catch {
        // Best-effort auth sync before joining private presence channel.
      }

      if (disposed) return;
      const nextChannel = supabase.channel(`fc-presence:${userId}`, { config: { private: true } });
      channel = nextChannel;

      nextChannel.subscribe((status) => {
        if (disposed || channel !== nextChannel) return;
        if (status === 'SUBSCRIBED') {
          subscribed = true;
          retryAttempt = 0;
          clearRetryTimer();
          void track();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          subscribed = false;
          scheduleReconnect();
        }
      });
    };

    // Always run an independent activity heartbeat so friends see accurate online status
    // even if the Realtime WebSocket takes a moment to authenticate or reconnect.
    touchActivity();
    const heartbeatTimer = setInterval(touchActivity, ACTIVITY_HEARTBEAT_MS);
    void connectChannel();

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      appActive = state === 'active';
      if (disposed) return;
      if (appActive) {
        touchActivity();
        if (subscribed) void track();
        else {
          clearRetryTimer();
          void connectChannel();
        }
      } else if (subscribed && channel) {
        void channel.untrack().catch(() => undefined);
      }
    });

    return () => {
      disposed = true;
      clearRetryTimer();
      clearInterval(heartbeatTimer);
      appStateSubscription.remove();
      if (channel) {
        const closing = channel;
        channel = null;
        void supabase.removeChannel(closing).catch(() => undefined);
      }
    };
  }, [userId, accessToken]);
}
