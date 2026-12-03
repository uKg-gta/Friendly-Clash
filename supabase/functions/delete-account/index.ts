import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed" });

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply(401, { error: "A signed-in session is required." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(500, { error: "Deletion is not configured on the server." });

  const authClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error: authError } = await authClient.auth.getUser(token);
  if (authError || !data.user) return reply(401, { error: "Your session is invalid or has expired." });

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userId = data.user.id;

  // Re-list from offset zero after each delete so shifting rows are never skipped.
  // More than 1,000 files aborts deletion rather than leaving orphaned objects.
  for (let pass = 0; pass < 11; pass += 1) {
    const { data: files, error } = await admin.storage.from("avatars").list(userId, { limit: 100, offset: 0 });
    if (error) return reply(500, { error: "Could not prepare avatar files for deletion." });

    const paths = (files ?? []).filter((file) => Boolean(file.id)).map((file) => `${userId}/${file.name}`);
    if (paths.length === 0) break;
    if (pass === 10) {
      return reply(500, { error: "Too many avatar files to clean safely. Your account was not deleted." });
    }

    const { error: removeError } = await admin.storage.from("avatars").remove(paths);
    if (removeError) return reply(500, { error: "Avatar cleanup failed. Your account was not deleted." });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(userId, false);
  if (deleteError) return reply(500, { error: "Supabase could not delete your account. Please try again." });
  return reply(200, { success: true });
});
