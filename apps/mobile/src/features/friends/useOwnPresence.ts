import { useEffect } from 'react';
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';

export function useOwnPresence(userId: string | undefined) {
  useEffect(() => {
    if (!userId) return undefined;

    let disposed = false;
    let subscribed = false;
    let appActive = AppState.currentState === 'active';
    const channel = supabase.channel(`fc-presence:${userId}`, { config: { private: true } });

    const track = async () => {
      if (disposed || !subscribed || !appActive) return;
      await channel.track({ userId, onlineAt: new Date().toISOString() });
      void supabase.rpc('touch_my_activity', { p_activity_status: 'online' });
    };

    channel.subscribe((status) => {
      if (disposed) return;
      if (status === 'SUBSCRIBED') {
        subscribed = true;
        void track();
      } else if (status === 'CHANNEL_ERROR' || status === 'CLOSED') {
        subscribed = false;
      }
    });

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      appActive = state === 'active';
      if (!subscribed || disposed) return;
      if (appActive) void track();
      else void channel.untrack();
    });

    return () => {
      disposed = true;
      appStateSubscription.remove();
      void supabase.removeChannel(channel);
    };
  }, [userId]);
}
