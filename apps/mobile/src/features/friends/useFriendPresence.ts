import { useEffect, useMemo, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

function hasPresence(channel: RealtimeChannel) {
  try {
    return Object.keys(channel.presenceState()).length > 0;
  } catch {
    return false;
  }
}

type ChannelEntry = {
  channel: RealtimeChannel;
  online: boolean;
  listeners: Set<(online: boolean) => void>;
};

// Shared reference-counted registry so simultaneously mounted tabs (Home & Friends)
// reuse one Realtime channel per friend instead of colliding on identical topic names.
const sharedChannels = new Map<string, ChannelEntry>();

function notify(entry: ChannelEntry, online: boolean) {
  if (entry.online === online) return;
  entry.online = online;
  for (const listener of entry.listeners) {
    try {
      listener(online);
    } catch {
      // Ignore individual subscriber errors.
    }
  }
}

function subscribeFriendPresence(friendId: string, listener: (online: boolean) => void): () => void {
  let entry = sharedChannels.get(friendId);
  if (!entry) {
    try {
      const channel = supabase.channel(`fc-presence:${friendId}`, { config: { private: true } });
      entry = { channel, online: false, listeners: new Set() };
      sharedChannels.set(friendId, entry);
      const currentEntry = entry;
      channel
        .on('presence', { event: 'sync' }, () => notify(currentEntry, hasPresence(channel)))
        .on('presence', { event: 'join' }, () => notify(currentEntry, true))
        .on('presence', { event: 'leave' }, () => notify(currentEntry, hasPresence(channel)))
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') notify(currentEntry, hasPresence(channel));
          if (status === 'CHANNEL_ERROR' || status === 'CLOSED') notify(currentEntry, false);
        });
    } catch {
      return () => undefined;
    }
  }

  entry.listeners.add(listener);
  listener(entry.online);

  return () => {
    const active = sharedChannels.get(friendId);
    if (!active) return;
    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      sharedChannels.delete(friendId);
      try {
        void supabase.removeChannel(active.channel);
      } catch {
        // Channel may already be closed.
      }
    }
  };
}

export function useFriendPresence(friendIds: string[]) {
  const [presence, setPresence] = useState<{ key: string; ids: Set<string> }>({ key: '', ids: new Set() });
  const friendKey = useMemo(
    () =>
      [
        ...new Set(
          (Array.isArray(friendIds) ? friendIds : []).filter(
            (id): id is string => typeof id === 'string' && id.length > 0,
          ),
        ),
      ]
        .sort()
        .join(','),
    [friendIds],
  );

  useEffect(() => {
    let disposed = false;
    const unsubscribes: Array<() => void> = [];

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
      unsubscribes.push(subscribeFriendPresence(friendId, (online) => updatePresence(friendId, online)));
    }

    return () => {
      disposed = true;
      for (const unsubscribe of unsubscribes) unsubscribe();
    };
  }, [friendKey]);

  return presence.key === friendKey ? presence.ids : new Set<string>();
}
