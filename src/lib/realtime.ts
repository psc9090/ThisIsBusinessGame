/**
 * Browser-side Supabase Realtime Broadcast subscriber.
 * Uses ONLY the public anon / sb_publishable_ key obtained from /api/realtime/config.
 * NEVER handles service_role / sb_secret_ credentials.
 */
import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import { api } from './api.ts';

let browserClient: SupabaseClient | null = null;
let clientPromise: Promise<SupabaseClient | null> | null = null;

async function getRealtimeClient(): Promise<SupabaseClient | null> {
  if (browserClient) return browserClient;
  if (!clientPromise) {
    clientPromise = api
      .realtimeConfig()
      .then((cfg) => {
        if (!cfg.enabled || !cfg.url || !cfg.anonKey) return null;
        browserClient = createClient(cfg.url, cfg.anonKey, {
          auth: {
            autoRefreshToken: false,
            persistSession: false,
            detectSessionInUrl: false,
          },
          realtime: {
            params: {
              eventsPerSecond: 10,
            },
          },
        });
        return browserClient;
      })
      .catch(() => null);
  }
  return clientPromise;
}

export interface GameBroadcastPayload {
  event?: string;
  gameId?: string;
  gameCode?: string;
  version?: number;
  updatedAt?: string;
}

export function subscribeToGameRealtime(
  gameId: string,
  onEvent: (payload: GameBroadcastPayload) => void,
  onStatusChange?: (status: 'SUBSCRIBED' | 'CLOSED' | 'CHANNEL_ERROR') => void
): () => void {
  let active = true;
  let channel: RealtimeChannel | null = null;

  getRealtimeClient().then((client) => {
    if (!active || !client) return;
    channel = client
      .channel(`tib:game:${gameId}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'game_updated' }, (msg) => {
        if (!active) return;
        onEvent((msg.payload || {}) as GameBroadcastPayload);
      })
      .subscribe((status) => {
        if (!active || !onStatusChange) return;
        if (status === 'SUBSCRIBED') onStatusChange('SUBSCRIBED');
        else if (status === 'CLOSED') onStatusChange('CLOSED');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') onStatusChange('CHANNEL_ERROR');
      });
  });

  return () => {
    active = false;
    if (channel && browserClient) {
      void browserClient.removeChannel(channel);
    }
  };
}

export function subscribeToLobbyRealtime(onEvent: (payload: GameBroadcastPayload) => void): () => void {
  let active = true;
  let channel: RealtimeChannel | null = null;

  getRealtimeClient().then((client) => {
    if (!active || !client) return;
    channel = client
      .channel('tib:lobby', { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'lobby_updated' }, (msg) => {
        if (!active) return;
        onEvent((msg.payload || {}) as GameBroadcastPayload);
      })
      .subscribe();
  });

  return () => {
    active = false;
    if (channel && browserClient) {
      void browserClient.removeChannel(channel);
    }
  };
}
