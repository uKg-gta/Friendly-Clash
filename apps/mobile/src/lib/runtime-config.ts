import Constants from 'expo-constants';

type PublicAppConfig = {
  supabaseUrl?: unknown;
  supabasePublishableKey?: unknown;
  googleWebClientId?: unknown;
  gameServerUrl?: unknown;
  durableGameServerUrl?: unknown;
};

const extra = (Constants.expoConfig?.extra ?? {}) as PublicAppConfig;

function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing public app configuration: ${name}`);
  }
  return value;
}

const envGameServerUrl = process.env.EXPO_PUBLIC_GAME_SERVER_URL;
const envDurableGameServerUrl = process.env.EXPO_PUBLIC_DURABLE_GAME_SERVER_URL;

export const runtimeConfig = {
  supabaseUrl: required(extra.supabaseUrl, 'supabaseUrl'),
  supabasePublishableKey: required(extra.supabasePublishableKey, 'supabasePublishableKey'),
  googleWebClientId: required(extra.googleWebClientId, 'googleWebClientId'),
  durableGameServerUrl:
    (typeof envDurableGameServerUrl === 'string' && envDurableGameServerUrl.trim()) ||
    (typeof extra.durableGameServerUrl === 'string' && extra.durableGameServerUrl.trim()) ||
    '',
  gameServerUrl:
    (typeof envGameServerUrl === 'string' && envGameServerUrl.trim()) ||
    (typeof extra.gameServerUrl === 'string' && extra.gameServerUrl.trim()) ||
    '',
};
