import {
  asRecord, clamp, parseRecord, MAX_TEXT, MAX_TOOL_NAME, MAX_TS, MAX_FILE_PATH,
  MAX_SESSION_ID, MAX_PROJECT_PATH, type LineMeta, type ParsedEvent,
} from "./util.js";

const PATCH_FILE_RE = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm;
const MAX_PATCH_FILES = 100;

function patchFilesFromText(input: string): string[] {
  return [...input.matchAll(PATCH_FILE_RE)]
    .map((m) => m[1].trim())
    .filter((p) => p.length > 0 && p.length <= MAX_FILE_PATH)
    .slice(0, MAX_PATCH_FILES);
}

function patchFiles(args: string): string[] {
  // function_call apply_patch arguments are a JSON string {input: "<patch text>"};
  // fall back to treating args as raw patch text if it is not JSON.
  let input = args;
  try {
    const inner = asRecord(JSON.parse(args))?.input;
    input = typeof inner === "string" ? inner : "";
  } catch { /* args is raw patch text */ }
  return patchFilesFromText(input);
}

function assistantText(content: unknown[]): string {
  return content
    .map((b) => {
      const block = asRecord(b);
      if (!block || block.type !== "output_text") return "";
      return typeof block.text === "string" ? block.text : "";
    })
    .filter((t) => t.length > 0)
    .join("\n");
}

export function parseCodexLine(raw: string): ParsedEvent[] {
  const obj = parseRecord(raw);
  if (!obj) return [];
  const p = asRecord(obj.payload);
  if (!p) return [];
  const ts = clamp(String(obj.timestamp ?? ""), MAX_TS);

  if (obj.type === "event_msg" && p.type === "user_message") {
    const message = typeof p.message === "string" ? p.message : "";
    return [{ ts, type: "user_prompt", text: clamp(message, MAX_TEXT), filesTouched: [] }];
  }
  if (obj.type !== "response_item") return [];

  if (p.type === "message" && p.role === "assistant" && Array.isArray(p.content)) {
    const text = assistantText(p.content as unknown[]);
    return text ? [{ ts, type: "assistant_msg", text: clamp(text, MAX_TEXT), filesTouched: [] }] : [];
  }
  if (p.type === "function_call") {
    const name = clamp(String(p.name ?? ""), MAX_TOOL_NAME);
    const args = typeof p.arguments === "string" ? p.arguments : "";
    return [{
      ts, type: "tool_use", toolName: name, text: clamp(args, MAX_TEXT),
      filesTouched: name === "apply_patch" ? patchFiles(args) : [],
    }];
  }
  if (p.type === "custom_tool_call") {
    // Codex ~0.130.0 emits apply_patch this way: patch text RAW in payload.input.
    const name = clamp(String(p.name ?? ""), MAX_TOOL_NAME);
    const input = typeof p.input === "string" ? p.input : "";
    return [{
      ts, type: "tool_use", toolName: name, text: clamp(input, MAX_TEXT),
      filesTouched: name === "apply_patch" ? patchFilesFromText(input) : [],
    }];
  }
  if (p.type === "function_call_output" || p.type === "custom_tool_call_output") {
    const output = typeof p.output === "string" ? p.output : "";
    return [{ ts, type: "tool_result", text: clamp(output, MAX_TEXT), filesTouched: [] }];
  }
  return [];
}

export function extractCodexMeta(raw: string): LineMeta | null {
  const obj = parseRecord(raw);
  if (!obj || obj.type !== "session_meta") return null;
  const p = asRecord(obj.payload);
  if (!p || typeof p.id !== "string" || typeof p.cwd !== "string") return null;
  return {
    sessionId: clamp(p.id, MAX_SESSION_ID),
    projectPath: clamp(p.cwd, MAX_PROJECT_PATH),
    ts: clamp(String(obj.timestamp ?? ""), MAX_TS),
  };
}
