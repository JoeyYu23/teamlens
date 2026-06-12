import { watch } from "chokidar";
import { homedir } from "node:os";
import { join } from "node:path";
import { statSync } from "node:fs";
import type { SessionMeta, Tool } from "@teamlens/shared";
import { readNewLines } from "./tailer.js";
import { parseClaudeLine, extractClaudeMeta } from "./parsers/claude.js";
import { parseCodexLine, extractCodexMeta } from "./parsers/codex.js";
import type { LineMeta, ParsedEvent } from "./parsers/util.js";
import { isAllowed, type Config } from "./config.js";
import { Pusher } from "./pusher.js";

interface FileState {
  // null until the first (serialized) processFile call initializes it.
  offset: number | null;
  meta?: SessionMeta;
  denied?: boolean;
  // Per-file promise chain: serializes all reads of this path so overlapping
  // chokidar events never read the same offset twice (duplicate pushes).
  chain: Promise<void>;
}

// Files created within this window are treated as brand-new sessions and
// read from offset 0 (see decideInitialOffset).
const NEW_FILE_WINDOW_MS = 10_000;

const FLUSH_INTERVAL_MS = 2_000;

export interface InitialOffsetStats {
  size: number;
  birthtimeMs: number;
}

// chokidar fires `add` for a brand-new session file with its first lines
// already written; starting at EOF would drop the opening user prompt (which
// the now-view summary leads with). Files created within the last 10s are
// read from 0; older files start at EOF so history is not re-pushed.
// Keyed on creation time (birthtimeMs, real on macOS/APFS), NOT mtime: an
// actively-written session always has a fresh mtime, so keying on mtime
// would re-push the full history of every active session on daemon restart.
export function decideInitialOffset(stats: InitialOffsetStats, nowMs = Date.now()): number {
  return nowMs - stats.birthtimeMs < NEW_FILE_WINDOW_MS ? 0 : stats.size;
}

const parsers: Record<Tool, {
  parse: (l: string) => ParsedEvent[];
  meta: (l: string) => LineMeta | null;
}> = {
  claude_code: { parse: parseClaudeLine, meta: extractClaudeMeta },
  codex: { parse: parseCodexLine, meta: extractCodexMeta },
};

export function startDaemon(config: Config): void {
  const pusher = new Pusher(config.serverUrl, config.token);
  const states = new Map<string, FileState>();
  const roots: Array<[string, Tool]> = [
    [join(homedir(), ".claude", "projects"), "claude_code"],
    [join(homedir(), ".codex", "sessions"), "codex"],
  ];

  async function processFile(tool: Tool, path: string, st: FileState): Promise<void> {
    if (st.denied) return;
    if (st.offset === null) st.offset = decideInitialOffset(statSync(path));
    // An EOF-initialized offset can land mid-line of an in-flight write, so
    // the first read may yield one garbage fragment; the parsers return []
    // for malformed JSON, so no special handling is needed.
    const { lines, newOffset } = await readNewLines(path, st.offset);
    st.offset = newOffset;
    const events: ParsedEvent[] = [];
    for (const line of lines) {
      if (!st.meta) {
        const m = parsers[tool].meta(line);
        if (m) {
          if (!isAllowed(m.projectPath, config.allowlist)) { st.denied = true; return; }
          st.meta = {
            sessionId: m.sessionId, tool, projectPath: m.projectPath,
            gitBranch: m.gitBranch, startedAt: m.ts,
          };
        }
      }
      events.push(...parsers[tool].parse(line));
    }
    if (st.meta && events.length) pusher.enqueue(st.meta, events);
  }

  const onFsEvent = (tool: Tool) => (path: string): void => {
    if (!path.endsWith(".jsonl")) return;
    let st = states.get(path);
    if (!st) {
      st = { offset: null, chain: Promise.resolve() };
      states.set(path, st);
    }
    const state = st;
    // The catch keeps the chain alive and absorbs tailer/stat errors (e.g.
    // ENOENT on a deleted file) so the daemon never crashes or leaks an
    // unhandled rejection.
    state.chain = state.chain
      .then(() => processFile(tool, path, state))
      .catch((err) => { console.error(`[collector] ${path}: ${String(err)}`); });
  };

  for (const [root, tool] of roots) {
    const handler = onFsEvent(tool);
    watch(root, {
      ignoreInitial: false,
      persistent: true,
      // Skip non-transcript files at the watcher level (directories must not
      // be ignored or recursion stops). The handler filters again as a guard.
      ignored: (p, stats) => Boolean(stats?.isFile()) && !p.endsWith(".jsonl"),
    })
      .on("add", handler)
      .on("change", handler)
      // Drop state on delete so a recreated file re-initializes its offset
      // instead of silently dying on a stale one.
      .on("unlink", (p) => { states.delete(p); })
      // EMFILE/EPERM and friends must not crash the daemon. A missing root
      // is tolerated by chokidar v5 (verified: ready fires, no error).
      .on("error", (err) => { console.error(`[collector] watcher ${root}: ${String(err)}`); });
    console.error(`[collector] watching ${root} (${tool})`);
  }
  setInterval(() => { void pusher.flush(); }, FLUSH_INTERVAL_MS);
}
