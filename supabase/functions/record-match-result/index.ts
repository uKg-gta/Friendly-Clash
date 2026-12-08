import { withSupabase } from "npm:@supabase/server@1.10.0";
import { verifyResultRequest } from "./signature.ts";
import { readBoundedBody } from "./body.ts";

const MAX_BODY_BYTES = 32 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reply(status: number, body: Record<string, unknown>) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export default {
  fetch: withSupabase({ auth: "none" }, async (request, context) => {
    if (request.method !== "POST") return reply(405, { error: "Method not allowed." });

    const secret = Deno.env.get("FRIENDLY_CLASH_RESULTS_HMAC_SECRET") ?? "";
    if (secret.length < 32) return reply(503, { error: "The result writer is not configured." });

    const timestamp = request.headers.get("x-fc-timestamp") ?? "";
    const requestId = request.headers.get("x-fc-request-id") ?? "";
    const signature = request.headers.get("x-fc-signature") ?? "";
    if (!UUID_PATTERN.test(requestId)) return reply(400, { error: "Invalid result request identifier." });

    const body = await readBoundedBody(request.body, request.headers.get("content-length"), MAX_BODY_BYTES);
    if (!body.ok) {
      return body.reason === "too_large"
        ? reply(413, { error: "The match result is too large." })
        : reply(400, { error: "The match result body is invalid." });
    }
    const rawBody = body.body;

    const verified = await verifyResultRequest(secret, timestamp, requestId, rawBody, signature);
    if (!verified) return reply(401, { error: "The match result signature is invalid or expired." });

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody) as unknown;
    } catch {
      return reply(400, { error: "The match result body is invalid." });
    }
    if (!isRecord(payload) || payload.matchId !== requestId) {
      return reply(400, { error: "The signed request identifier does not match the result." });
    }

    const { data, error } = await context.supabaseAdmin.rpc("fc_record_match_result", {
      p_payload: payload,
    });
    if (error) {
      // Do not echo database details or payload values to an unauthenticated caller.
      return reply(error.code === "23505" ? 409 : 422, { error: "The authoritative match result was rejected." });
    }

    return reply(200, { accepted: true, matchId: data });
  }),
};
