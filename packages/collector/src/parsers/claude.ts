import type { SessionEvent } from "@teamlens/shared";

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
// Edit-content payloads are noise in a digest; the file path carries the signal.
const DIGEST_OMIT_KEYS = new Set(["old_string", "new_string", "edits", "new_source"]);
// Bounds mirror SessionEventSchema limits; the parser is the designated clamp point.
const MAX_TEXT = 30_000;
const MAX_TOOL_NAME = 200;
const MAX_TS = 64;
const MAX_FILE_PATH = 1024;
const MAX_DIGEST_VALUE = 200;

export type ParsedEvent = Omit<SessionEvent, "toolName"> & { toolName?: string };

export interface LineMeta {
  sessionId: string;
  projectPath: string;
  gitBranch?: string;
  ts: string;
}

// Slicing UTF-16 can split a surrogate pair; toWellFormed repairs the cut edge.
function clamp(s: string, max: number): string {
  return s.length > max ? s.slice(0, max).toWellFormed() : s;
}

// JSON.parse succeeds for literal null/true/42/arrays; only plain objects are usable lines.
function parseRecord(raw: string): Record<string, unknown> | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

function blockContentToText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => {
        if (!b || typeof b !== "object") return "";
        const text = (b as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      })
      .join("\n");
  }
  return "";
}

function toolUseDigest(input: Record<string, unknown>): string {
  // Null prototype keeps a "__proto__" key from JSON.parse as an own property.
  const digest: Record<string, unknown> = Object.create(null);
  for (const [k, v] of Object.entries(input)) {
    if (DIGEST_OMIT_KEYS.has(k)) continue;
    digest[k] = typeof v === "string" && v.length > MAX_DIGEST_VALUE
      ? `${clamp(v, MAX_DIGEST_VALUE)}…`
      : v;
  }
  return JSON.stringify(digest);
}

function editedFiles(name: string, input: Record<string, unknown>): string[] {
  if (!EDIT_TOOLS.has(name)) return [];
  const p = input.file_path ?? input.notebook_path;
  return typeof p === "string" && p.length <= MAX_FILE_PATH ? [p] : [];
}

export function parseClaudeLine(raw: string): ParsedEvent[] {
  const obj = parseRecord(raw);
  if (!obj) return [];
  if (obj.isMeta || obj.isSidechain) return [];
  if (obj.type !== "user" && obj.type !== "assistant") return [];
  const msg = obj.message as { content?: unknown } | undefined;
  const ts = clamp(String(obj.timestamp ?? ""), MAX_TS);
  if (!msg) return [];

  if (typeof msg.content === "string") {
    return [{ ts, type: "user_prompt", text: clamp(msg.content, MAX_TEXT), filesTouched: [] }];
  }
  if (!Array.isArray(msg.content)) return [];

  const out: ParsedEvent[] = [];
  for (const b of msg.content as unknown[]) {
    if (!b || typeof b !== "object") continue;
    const block = b as Record<string, unknown>;
    if (block.type === "text") {
      const text = typeof block.text === "string" ? block.text : "";
      const type = obj.type === "assistant" ? "assistant_msg" : "user_prompt";
      out.push({ ts, type, text: clamp(text, MAX_TEXT), filesTouched: [] });
    } else if (block.type === "tool_use") {
      const name = clamp(String(block.name ?? ""), MAX_TOOL_NAME);
      const input = block.input !== null && typeof block.input === "object"
        ? (block.input as Record<string, unknown>)
        : {};
      out.push({
        ts, type: "tool_use", toolName: name,
        text: clamp(toolUseDigest(input), MAX_TEXT),
        filesTouched: editedFiles(name, input),
      });
    } else if (block.type === "tool_result") {
      out.push({ ts, type: "tool_result", text: clamp(blockContentToText(block.content), MAX_TEXT), filesTouched: [] });
    }
  }
  return out;
}

export function extractClaudeMeta(raw: string): LineMeta | null {
  const obj = parseRecord(raw);
  if (!obj) return null;
  if (obj.type !== "user" && obj.type !== "assistant") return null;
  if (typeof obj.sessionId !== "string" || typeof obj.cwd !== "string") return null;
  return {
    sessionId: obj.sessionId,
    projectPath: obj.cwd,
    gitBranch: typeof obj.gitBranch === "string" ? obj.gitBranch : undefined,
    ts: clamp(String(obj.timestamp ?? ""), MAX_TS),
  };
}
