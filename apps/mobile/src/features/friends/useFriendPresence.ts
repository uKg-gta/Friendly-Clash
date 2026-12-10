import { useEffect, useMemo, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

const BASE_RETRY_MS = 2_000;
const MAX_RETRY_MS = 12_000;

function hasPresence(channel: RealtimeChannel) {
  try {
    return Object.keys(channel.presenceState()).length > 0;
  } catch {
    return false;
  }
}

type ChannelStatus = 'subscribing' | 'subscribed' | 'error';

type ChannelEntry = {
  friendId: string;
  channel: RealtimeChannel | null;
  status: ChannelStatus;
  online: boolean;
  retryAttempt: number;
  retryTimer: ReturnType<typeof setTimeout> | null;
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

function clearEntryRetry(entry: ChannelEntry) {
  if (entry.retryTimer !== null) {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
  }
}

async function syncRealtimeAuthToken() {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token) {
      await supabase.realtime.setAuth(data.session.access_token);
    }
  } catch {
    // Best-effort auth sync.
  }
}

function scheduleEntryRetry(entry: ChannelEntry) {
  if (entry.listeners.size === 0 || sharedChannels.get(entry.friendId) !== entry) return;
  if (entry.retryTimer !== null) return;
  const delay = Math.min(BASE_RETRY_MS * 2 ** Math.min(entry.retryAttempt, 3), MAX_RETRY_MS);
  entry.retryAttempt += 1;
  entry.retryTimer = setTimeout(() => {
    entry.retryTimer = null;
    if (entry.listeners.size > 0 && sharedChannels.get(entry.friendId) === entry) {
      void connectEntry(entry);
    }
  }, delay);
}

async function connectEntry(entry: ChannelEntry) {
  if (entry.listeners.size === 0 || sharedChannels.get(entry.friendId) !== entry) return;

  if (entry.channel) {
    const stale = entry.channel;
    entry.channel = null;
    try {
      void supabase.removeChannel(stale);
    } catch {
      // Ignore removal errors on stale channels.
    }
  }

  entry.status = 'subscribing';
  await syncRealtimeAuthToken();

  if (entry.listeners.size === 0 || sharedChannels.get(entry.friendId) !== entry) return;

  try {
    const channel = supabase.channel(`fc-presence:${entry.friendId}`, { config: { private: true } });
    entry.channel = channel;
    channel
      .on('presence', { event: 'sync' }, () => {
        if (entry.channel === channel) notify(entry, hasPresence(channel));
      })
      .on('presence', { event: 'join' }, () => {
        if (entry.channel === channel) notify(entry, true);
      })
      .on('presence', { event: 'leave' }, () => {
        if (entry.channel === channel) notify(entry, hasPresence(channel));
      })
      .subscribe((status) => {
        if (entry.channel !== channel) return;
        if (status === 'SUBSCRIBED') {
          entry.status = 'subscribed';
          entry.retryAttempt = 0;
          clearEntryRetry(entry);
          notify(entry, hasPresence(channel));
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          entry.status = 'error';
          notify(entry, false);
          scheduleEntryRetry(entry);
        }
      });
  } catch {
    entry.status = 'error';
    scheduleEntryRetry(entry);
  }
}

/**
 * Re-syncs Realtime auth and retries any friend presence channels that failed or disconnected.
 * Safe to call when the user taps Refresh on the Friends screen.
 */
export async function retryFriendPresence(): Promise<void> {
  await syncRealtimeAuthToken();
  for (const entry of sharedChannels.values()) {
    if (entry.listeners.size === 0) continue;
    if (entry.status === 'subscribed' && entry.channel) {
      notify(entry, hasPresence(entry.channel));
    } else {
      clearEntryRetry(entry);
      entry.retryAttempt = 0;
      void connectEntry(entry);
    }
  }
}

function subscribeFriendPresence(friendId: string, listener: (online: boolean) => void): () => void {
  let entry = sharedChannels.get(friendId);
  if (!entry) {
    entry = {
      friendId,
      channel: null,
      status: 'subscribing',
      online: false,
      retryAttempt: 0,
      retryTimer: null,
      listeners: new Set(),
    };
    sharedChannels.set(friendId, entry);
    entry.listeners.add(listener);
    void connectEntry(entry);
  } else {
    entry.listeners.add(listener);
    listener(entry.online);
    if (entry.status === 'error') {
      clearEntryRetry(entry);
      void connectEntry(entry);
    }
  }

  return () => {
    const active = sharedChannels.get(friendId);
    if (!active) return;
    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      clearEntryRetry(active);
      sharedChannels.delete(friendId);
      if (active.channel) {
        const closing = active.channel;
        active.channel = null;
        try {
          void supabase.removeChannel(closing);
        } catch {
          // Channel may already be closed.
        }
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
