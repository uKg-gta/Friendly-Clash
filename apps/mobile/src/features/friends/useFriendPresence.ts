import { useEffect, useMemo, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

function hasPresence(channel: RealtimeChannel) {
  return Object.keys(channel.presenceState()).length > 0;
}

export function useFriendPresence(friendIds: string[]) {
  const [presence, setPresence] = useState<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });
  const friendKey = useMemo(() => [...new Set(friendIds)].sort().join(','), [friendIds]);

  useEffect(() => {
    let disposed = false;
    const channels = new Map<string, RealtimeChannel>();

    const updatePresence = (friendId: string, online: boolean) => {
      if (disposed) return;
      setPresence((current) => {
        const next = new Set(current.key === friendKey ? current.ids : []);
        if (online) next.add(friendId);
        else next.delete(friendId);
        return { key: friendKey, ids: next };
      });
    };

    for (const friendId of friendKey ? friendKey.split(',') : []) {
      const channel = supabase.channel(`fc-presence:${friendId}`, { config: { private: true } });
      channels.set(friendId, channel);
      channel
        .on('presence', { event: 'sync' }, () => updatePresence(friendId, hasPresence(channel)))
        .on('presence', { event: 'join' }, () => updatePresence(friendId, true))
        .on('presence', { event: 'leave' }, () => updatePresence(friendId, hasPresence(channel)))
        .subscribe((status) => {
          if (!disposed && status === 'SUBSCRIBED') updatePresence(friendId, hasPresence(channel));
          if (!disposed && (status === 'CHANNEL_ERROR' || status === 'CLOSED')) updatePresence(friendId, false);
        });
    }

    return () => {
      disposed = true;
      for (const channel of channels.values()) void supabase.removeChannel(channel);
    };
  }, [friendKey]);

  return presence.key === friendKey ? presence.ids : new Set<string>();
}
