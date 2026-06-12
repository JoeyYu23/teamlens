import Fastify, { type FastifyError } from "fastify";
import cors from "@fastify/cors";
import { registerIngest } from "./ingest.js";
import { registerRoutes } from "./routes.js";

export function buildApp(onIngest?: (sessionId: string) => void) {
  // The collector can legitimately send 500 events x 30k chars (~15MB);
  // Fastify's default 1MB bodyLimit would reject those before validation.
  const app = Fastify({ bodyLimit: 20 * 1024 * 1024 });
  // Fastify's default error handler sends error.message verbatim, which would
  // leak Postgres internals on 500s. Pass 4xx through, mask everything else.
  app.setErrorHandler((err: FastifyError, _req, reply) => {
    const status = err.statusCode ?? 500;
    if (status < 500) return reply.code(status).send({ error: err.message });
    console.error("[app] request error", err);
    return reply.code(500).send({ error: "internal" });
  });
  app.register(cors, { origin: true });
  registerIngest(app, onIngest);
  registerRoutes(app);
  return app;
}
