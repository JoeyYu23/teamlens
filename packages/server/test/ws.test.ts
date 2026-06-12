import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/app.js";
import { registerWs, broadcast } from "../src/ws.js";

// fastify.inject cannot exercise WebSocket upgrades, so this listens on an
// ephemeral port and connects with Node's built-in WebSocket client.
describe("websocket broadcast", () => {
  let app: ReturnType<typeof buildApp>;
  let port: number;

  beforeAll(async () => {
    app = buildApp();
    await registerWs(app);
    await app.listen({ port: 0, host: "127.0.0.1" });
    port = (app.server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await app.close();
  });

  it("delivers broadcast payloads to connected clients", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    const received = new Promise<string>((resolve) => {
      ws.onmessage = (e) => resolve(String(e.data));
    });

    broadcast({ type: "ingest", sessionId: "s1" });

    expect(JSON.parse(await received)).toEqual({ type: "ingest", sessionId: "s1" });
    ws.close();
  });

  it("does not throw when a client is closing or closed", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = reject;
    });
    ws.close();

    expect(() => broadcast({ type: "sessions_changed" })).not.toThrow();
  });
});
