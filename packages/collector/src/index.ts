import { loadConfig } from "./config.js";
import { startDaemon } from "./daemon.js";

try {
  startDaemon(loadConfig());
} catch (err) {
  // loadConfig produces an actionable message; a stack trace adds only noise.
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
