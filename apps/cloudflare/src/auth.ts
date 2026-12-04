import type { PlayerIdentity } from "./types.js";

type Env = {
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
};

export async function authenticateSupabaseToken(env: Env, accessToken: string): Promise<PlayerIdentity | null> {
  if (!accessToken.trim()) return null;
  const projectUrl = typeof env.SUPABASE_URL === "string" ? env.SUPABASE_URL : "";
  const publishableKey = typeof env.SUPABASE_PUBLISHABLE_KEY === "string" ? env.SUPABASE_PUBLISHABLE_KEY : "";
  const baseUrl = projectUrl.replace(/\/$/, "");
  if (!baseUrl.startsWith("https://") || !publishableKey) return null;

  try {
    const authResponse = await fetch(`${baseUrl}/auth/v1/user`, {
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!authResponse.ok) return null;

    const authUser = (await authResponse.json()) as { id?: unknown };
    if (typeof authUser.id !== "string" || !authUser.id) return null;

    const query = new URLSearchParams({
      id: `eq.${authUser.id}`,
      select: "username,display_name",
    });
    const profileResponse = await fetch(`${baseUrl}/rest/v1/profiles?${query.toString()}`, {
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
    if (!profileResponse.ok) return null;

    const profiles = (await profileResponse.json()) as Array<{
      username?: unknown;
      display_name?: unknown;
    }>;
    const profile = profiles[0];
    if (
      !profile ||
      typeof profile.username !== "string" ||
      typeof profile.display_name !== "string"
    ) {
      return null;
    }

    return {
      userId: authUser.id,
      username: profile.username,
      displayName: profile.display_name,
    };
  } catch {
    return null;
  }
}
