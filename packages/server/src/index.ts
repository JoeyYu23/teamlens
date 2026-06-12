import { buildApp } from "./app.js";
import { registerWs, broadcast } from "./ws.js";
import { sweepSessions } from "./sweeper.js";
import { runSummarySweep } from "./summarizer.js";

const app = buildApp((sessionId) => broadcast({ type: "ingest", sessionId }));
await registerWs(app);

setInterval(async () => {
  // A rejection inside setInterval is an unhandled rejection that would
  // crash the process; a transient DB error must not take the server down.
  try {
    const changed = await sweepSessions();
    if (changed.length) broadcast({ type: "sessions_changed" });
  } catch (err) {
    console.error("[sweeper] sweep failed", err);
  }
}, 60_000);

setInterval(async () => {
  // Same rationale as above: a rejection inside setInterval would crash the
  // process; a transient API/DB error must not take the server down.
  try {
    await runSummarySweep((sessionId) => broadcast({ type: "summary", sessionId }));
  } catch (err) {
    console.error("[summarizer] sweep failed", err);
  }
}, 60_000);

await app.listen({ port: 8004, host: "0.0.0.0" });
console.log("teamlens server on :8004");
