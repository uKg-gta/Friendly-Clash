import { createSupabaseAuthenticator } from './auth/supabase-auth.js';
import { createGameServer } from './app.js';

function requiredEnvironment(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const supabaseUrl = requiredEnvironment('SUPABASE_URL');
const supabasePublishableKey = requiredEnvironment('SUPABASE_PUBLISHABLE_KEY');
const portValue = process.env.PORT ?? process.env.GAME_SERVER_PORT ?? '2567';
const port = Number(portValue);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error('PORT must be a valid TCP port.');
}

const host = process.env.GAME_SERVER_HOST ?? '0.0.0.0';
const server = createGameServer(createSupabaseAuthenticator(supabaseUrl, supabasePublishableKey));

await server.listen(port, host);
process.stdout.write(`Friendly Clash game server listening on ${host}:${port}\n`);
