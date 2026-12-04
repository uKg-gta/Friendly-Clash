import { createClient } from '@supabase/supabase-js';

export interface AuthenticatedPlayer {
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
}

export type PlayerAuthenticator = (accessToken: string) => Promise<AuthenticatedPlayer | null>;

const authOptions = {
  autoRefreshToken: false,
  persistSession: false,
  detectSessionInUrl: false,
};

export function createSupabaseAuthenticator(supabaseUrl: string, publishableKey: string): PlayerAuthenticator {
  const authClient = createClient(supabaseUrl, publishableKey, { auth: authOptions });

  return async (accessToken: string) => {
    if (!accessToken.trim()) return null;

    // Ask Supabase Auth to verify the presented access token.
    const { data, error } = await authClient.auth.getUser(accessToken);
    if (error || !data.user) return null;

    // Read the caller's own profile with the caller's JWT so profile RLS remains in force.
    const userClient = createClient(supabaseUrl, publishableKey, {
      auth: authOptions,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('username, display_name')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError || !profile) return null;

    return {
      userId: data.user.id,
      username: profile.username,
      displayName: profile.display_name,
    };
  };
}
