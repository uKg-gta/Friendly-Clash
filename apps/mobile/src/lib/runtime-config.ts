import Constants from "expo-constants";

type PublicAppConfig = {
  supabaseUrl?: unknown;
  supabasePublishableKey?: unknown;
  googleWebClientId?: unknown;
};

const extra = (Constants.expoConfig?.extra ?? {}) as PublicAppConfig;

function required(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`Missing public app configuration: ${name}`);
  }
  return value;
}

export const runtimeConfig = {
  supabaseUrl: required(extra.supabaseUrl, "supabaseUrl"),
  supabasePublishableKey: required(extra.supabasePublishableKey, "supabasePublishableKey"),
  googleWebClientId: required(extra.googleWebClientId, "googleWebClientId"),
};
