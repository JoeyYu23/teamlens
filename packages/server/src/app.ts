import Fastify from "fastify";
import cors from "@fastify/cors";
import { registerIngest } from "./ingest.js";

export function buildApp(onIngest?: (sessionId: string) => void) {
  // The collector can legitimately send 500 events x 30k chars (~15MB);
  // Fastify's default 1MB bodyLimit would reject those before validation.
  const app = Fastify({ bodyLimit: 20 * 1024 * 1024 });
  app.register(cors, { origin: true });
  registerIngest(app, onIngest);
  return app;
}
