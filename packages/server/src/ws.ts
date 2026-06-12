import websocket from "@fastify/websocket";
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";

const clients = new Set<WebSocket>();

export async function registerWs(app: FastifyInstance): Promise<void> {
  await app.register(websocket);
  app.get("/ws", { websocket: true }, (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
  });
}

export function broadcast(payload: { type: string; sessionId?: string }): void {
  const msg = JSON.stringify(payload);
  for (const c of clients) {
    // Skip half-closed sockets: send() on a CLOSING/CLOSED socket throws.
    if (c.readyState === c.OPEN) c.send(msg);
  }
}
