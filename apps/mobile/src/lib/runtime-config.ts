import Constants from 'expo-constants';

type PublicAppConfig = {
  supabaseUrl?: unknown;
  supabasePublishableKey?: unknown;
  googleWebClientId?: unknown;
  gameServerUrl?: unknown;
  eas?: {
    projectId?: unknown;
  };
};

const extra = (Constants.expoConfig?.extra ?? {}) as PublicAppConfig;

function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing public app configuration: ${name}`);
  }
  return value;
}

const envGameServerUrl = process.env.EXPO_PUBLIC_GAME_SERVER_URL;
const easProjectIdFromEas = Constants.easConfig?.projectId;
const easProjectIdFromExtra = typeof extra.eas?.projectId === 'string' ? extra.eas.projectId : '';

export const runtimeConfig = {
  supabaseUrl: required(extra.supabaseUrl, 'supabaseUrl'),
  supabasePublishableKey: required(extra.supabasePublishableKey, 'supabasePublishableKey'),
  googleWebClientId: required(extra.googleWebClientId, 'googleWebClientId'),
  gameServerUrl:
    (typeof envGameServerUrl === 'string' && envGameServerUrl.trim()) ||
    (typeof extra.gameServerUrl === 'string' && extra.gameServerUrl.trim()) ||
    '',
  easProjectId:
    (typeof easProjectIdFromEas === 'string' && easProjectIdFromEas.trim()) || easProjectIdFromExtra.trim() || '',
};
