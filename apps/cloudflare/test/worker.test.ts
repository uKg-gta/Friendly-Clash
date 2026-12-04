import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("Friendly Clash Cloudflare room Worker", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("exposes a lightweight health endpoint", async () => {
    const response = await exports.default.fetch("https://friendly-clash.test/health");
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      status: "ok",
      service: "friendly-clash-cloudflare-rooms",
      provider: "cloudflare-durable-objects",
    });
  });

  it("rejects unauthenticated room creation before creating a Durable Object", async () => {
    const response = await exports.default.fetch("https://friendly-clash.test/api/rooms", {
      method: "POST",
    });
    expect(response.status).toBe(401);
  });

  it("creates a SQLite-backed room and accepts a WebSocket upgrade", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      if (url.pathname === "/auth/v1/user") {
        return Response.json({ id: "test-host-user" });
      }
      if (url.pathname === "/rest/v1/profiles") {
        return Response.json([{ username: "test_host", display_name: "Test Host" }]);
      }
      return new Response("Unexpected test request.", { status: 404 });
    });

    const createResponse = await exports.default.fetch("https://friendly-clash.test/api/rooms", {
      method: "POST",
      headers: { Authorization: "Bearer integration-test-token" },
    });
    expect(createResponse.status).toBe(200);
    const result = (await createResponse.json()) as { roomCode: string };
    expect(result.roomCode).toMatch(/^[0-9a-z]{10}$/);

    const socketResponse = await exports.default.fetch(
      `https://friendly-clash.test/api/rooms/${result.roomCode}/connect`,
      { headers: { Upgrade: "websocket", Authorization: "Bearer integration-test-token" } },
    );
    expect(socketResponse.status).toBe(101);
    const clientSocket = (socketResponse as Response & { webSocket?: WebSocket }).webSocket;
    expect(clientSocket).toBeDefined();
    clientSocket?.accept();
    clientSocket?.close(1000, "Test complete");
  });

  it("requires authentication before routing a WebSocket to a Durable Object", async () => {
    const response = await exports.default.fetch("https://friendly-clash.test/api/rooms/0123456789/connect", {
      headers: { Upgrade: "websocket" },
    });
    expect(response.status).toBe(401);
    await response.text();
  });

  it("requires a WebSocket upgrade for a room connection", async () => {
    const response = await exports.default.fetch("https://friendly-clash.test/api/rooms/0123456789/connect");
    expect(response.status).toBe(426);
    await response.text();
  });

  it("does not expose unsupported endpoints", async () => {
    const response = await exports.default.fetch("https://friendly-clash.test/api/admin");
    expect(response.status).toBe(404);
  });
});
