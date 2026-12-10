import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ROOM_CODE_RE = /^[0-9a-z]{10}$/;
const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

type NotificationType = "room_invite" | "turn_alert" | "friend_online";

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers });
}

function isOptedIn(
  type: NotificationType,
  prefs: { room_invite_alerts?: boolean; turn_alerts?: boolean; friend_online_alerts?: boolean } | null,
): boolean {
  if (type === "room_invite") return prefs?.room_invite_alerts ?? true;
  if (type === "turn_alert") return prefs?.turn_alerts ?? true;
  if (type === "friend_online") return prefs?.friend_online_alerts ?? false;
  return false;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  if (request.method !== "POST") return reply(405, { error: "Method not allowed" });

  const token = request.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply(401, { error: "A signed-in session is required." });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return reply(500, { error: "Push delivery is not configured on the server." });

  const authClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) return reply(401, { error: "Your session is invalid or has expired." });

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return reply(400, { error: "Send a valid JSON payload." });
  }

  const recipientUserId = typeof payload.recipientUserId === "string" ? payload.recipientUserId.trim() : "";
  const type = payload.type as NotificationType;
  const rawRoomCode = typeof payload.roomCode === "string" ? payload.roomCode.trim().toLowerCase() : "";

  if (!UUID_RE.test(recipientUserId) || recipientUserId === authData.user.id) {
    return reply(400, { error: "Provide a valid recipient user ID." });
  }
  if (type !== "room_invite" && type !== "turn_alert" && type !== "friend_online") {
    return reply(400, { error: "Unsupported notification type." });
  }
  if (type === "room_invite" && !ROOM_CODE_RE.test(rawRoomCode)) {
    return reply(400, { error: "Provide a valid 10-character room code for room invites." });
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const senderId = authData.user.id;
  const userLow = senderId < recipientUserId ? senderId : recipientUserId;
  const userHigh = senderId < recipientUserId ? recipientUserId : senderId;

  const [{ data: friendship }, { data: blocks }, { data: senderProfile }, { data: prefs }, { data: tokens }] =
    await Promise.all([
      admin
        .from("friendships")
        .select("status")
        .eq("user_low", userLow)
        .eq("user_high", userHigh)
        .eq("status", "accepted")
        .maybeSingle(),
      admin
        .from("user_blocks")
        .select("blocker_id")
        .or(
          `and(blocker_id.eq.${senderId},blocked_id.eq.${recipientUserId}),and(blocker_id.eq.${recipientUserId},blocked_id.eq.${senderId})`,
        ),
      admin.from("profiles").select("display_name, username").eq("id", senderId).maybeSingle(),
      admin
        .from("notification_preferences")
        .select("room_invite_alerts, turn_alerts, friend_online_alerts")
        .eq("user_id", recipientUserId)
        .maybeSingle(),
      admin.from("push_tokens").select("expo_push_token").eq("user_id", recipientUserId),
    ]);

  if (!friendship || (blocks && blocks.length > 0)) {
    return reply(403, { error: "Notifications can only be sent to accepted, unblocked friends." });
  }

  if (!isOptedIn(type, prefs)) {
    return reply(200, { sent: 0, skipped: true, reason: "opted_out" });
  }

  const tokenList = (tokens ?? []).map((row) => row.expo_push_token).filter((value): value is string => Boolean(value));
  if (tokenList.length === 0) {
    return reply(200, { sent: 0, skipped: true, reason: "no_push_tokens" });
  }

  const senderLabel = senderProfile?.display_name || (senderProfile?.username ? `@${senderProfile.username}` : "A friend");
  const deepLinkUrl = ROOM_CODE_RE.test(rawRoomCode) ? `friendlyclash://room/${rawRoomCode}` : undefined;

  const title =
    type === "room_invite"
      ? "Friendly Clash Room Invite"
      : type === "turn_alert"
        ? "Your Turn in Ludo"
        : `${senderLabel} is online`;
  const body =
    type === "room_invite"
      ? `${senderLabel} invited you to join room ${rawRoomCode.toUpperCase()}.`
      : type === "turn_alert"
        ? `It's your turn to roll in room ${rawRoomCode ? rawRoomCode.toUpperCase() : "your Ludo match"}.`
        : `${senderLabel} just came online in Friendly Clash.`;

  const messages = tokenList.map((to) => ({
    to,
    sound: "default",
    title,
    body,
    data: {
      type,
      ...(ROOM_CODE_RE.test(rawRoomCode) ? { roomCode: rawRoomCode, url: deepLinkUrl } : {}),
    },
  }));

  const expoResponse = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });

  if (!expoResponse.ok) {
    return reply(502, { error: "Expo Push service returned an error.", status: expoResponse.status });
  }

  return reply(200, { sent: tokenList.length, skipped: false, url: deepLinkUrl ?? null });
});
