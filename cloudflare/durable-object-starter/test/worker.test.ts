import { createExecutionContext, evictDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";

const bindings = env as Env;

function invoke(request: Request): Promise<Response> {
  return worker.fetch(request, bindings, createExecutionContext());
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Friendly Clash Durable Objects Worker", () => {
  it("returns a healthy status without authenticating", async () => {
    const response = await invoke(new Request("https://friendly-clash.test/health"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      service: "friendly-clash-durable-server",
      backend: "cloudflare-durable-objects",
    });
  });

  it("rejects room creation without a Supabase access token", async () => {
    const response = await invoke(
      new Request("https://friendly-clash.test/api/rooms", { method: "POST" }),
    );
    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "UNAUTHENTICATED" },
    });
  });

  it("creates a private room after Supabase verifies the JWT and profile", async () => {
    const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
      );
      if (url.pathname.endsWith("/auth/v1/user")) {
        return Response.json({ id: "user-1" });
      }
      if (url.pathname.endsWith("/rest/v1/profiles")) {
        return Response.json([{ username: "player_one", display_name: "Player One" }]);
      }
      return new Response("Unexpected upstream request", { status: 404 });
    });
    vi.stubGlobal("fetch", fakeFetch);

    const response = await invoke(
      new Request("https://friendly-clash.test/api/rooms", {
        method: "POST",
        headers: { Authorization: "Bearer test-user-token" },
      }),
    );

    expect(response.status).toBe(201);
    const body = (await response.json()) as { roomCode: string };
    expect(body.roomCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    const room = bindings.LUDO_ROOMS.getByName(body.roomCode);
    await expect(room.getLobbySnapshot()).resolves.toMatchObject({
      roomCode: body.roomCode,
      hostUserId: "user-1",
      phase: "lobby",
      players: [{ userId: "user-1", username: "player_one", displayName: "Player One" }],
    });
  });

  it("persists room state across Durable Object eviction", async () => {
    const roomCode = "PERSIST42";
    const room = bindings.LUDO_ROOMS.getByName(roomCode);
    await room.createRoom(roomCode, {
      userId: "persisted-user",
      username: "persisted",
      displayName: "Persisted Player",
    });

    await evictDurableObject(room);

    await expect(room.getLobbySnapshot()).resolves.toMatchObject({
      roomCode,
      hostUserId: "persisted-user",
      players: [{ userId: "persisted-user", color: "red" }],
    });
  });
});
