import type { SessionEvent } from "@teamlens/shared";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// Edit-content payloads are noise in a digest; the file path carries the signal.
const DIGEST_OMIT_KEYS = new Set(["old_string", "new_string", "edits", "new_source"]);
const MAX_TEXT = 30_000;

export type ParsedEvent = Omit<SessionEvent, "toolName"> & { toolName?: string };

export interface LineMeta {
  sessionId: string;
  projectPath: string;
  gitBranch?: string;
  ts: string;
}

function truncate(s: string): string {
  return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s;
}

function blockContentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : ""))
      .join("\n");
  }
  return "";
}

function toolUseDigest(input: Record<string, unknown>): string {
  const digest: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (DIGEST_OMIT_KEYS.has(k)) continue;
    digest[k] = typeof v === "string" && v.length > 200 ? `${v.slice(0, 200)}…` : v;
  }
  return JSON.stringify(digest);
}

function editedFiles(name: string, input: Record<string, unknown>): string[] {
  if (!EDIT_TOOLS.has(name)) return [];
  const p = input.file_path ?? input.notebook_path;
  return typeof p === "string" ? [p] : [];
}

export function parseClaudeLine(raw: string): ParsedEvent[] {
  let obj: Record<string, unknown>;
  try { obj = JSON.parse(raw); } catch { return []; }
  if (obj.isMeta || obj.isSidechain) return [];
  if (obj.type !== "user" && obj.type !== "assistant") return [];
  const msg = obj.message as { content?: unknown } | undefined;
  const ts = String(obj.timestamp ?? "");
  if (!msg) return [];

  if (typeof msg.content === "string") {
    return [{ ts, type: "user_prompt", text: truncate(msg.content), filesTouched: [] }];
  }
  if (!Array.isArray(msg.content)) return [];

  const out: ParsedEvent[] = [];
  for (const b of msg.content as Record<string, unknown>[]) {
    if (b.type === "text" && obj.type === "assistant") {
      out.push({ ts, type: "assistant_msg", text: truncate(String(b.text ?? "")), filesTouched: [] });
    } else if (b.type === "text" && obj.type === "user") {
      out.push({ ts, type: "user_prompt", text: truncate(String(b.text ?? "")), filesTouched: [] });
    } else if (b.type === "tool_use") {
      const name = String(b.name ?? "");
      const input = (b.input ?? {}) as Record<string, unknown>;
      out.push({
        ts, type: "tool_use", toolName: name,
        text: truncate(toolUseDigest(input)),
        filesTouched: editedFiles(name, input),
      });
    } else if (b.type === "tool_result") {
      out.push({ ts, type: "tool_result", text: truncate(blockContentToText(b.content)), filesTouched: [] });
    }
  }
  return out;
}

export function extractClaudeMeta(raw: string): LineMeta | null {
  let obj: Record<string, unknown>;
  try { obj = JSON.parse(raw); } catch { return null; }
  if (obj.type !== "user" && obj.type !== "assistant") return null;
  if (typeof obj.sessionId !== "string" || typeof obj.cwd !== "string") return null;
  return {
    sessionId: obj.sessionId,
    projectPath: obj.cwd,
    gitBranch: typeof obj.gitBranch === "string" ? obj.gitBranch : undefined,
    ts: String(obj.timestamp ?? ""),
  };
}
