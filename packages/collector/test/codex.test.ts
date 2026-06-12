import { describe, it, expect } from "vitest";
import { parseCodexLine, extractCodexMeta } from "../src/parsers/codex.js";

const metaLine = JSON.stringify({
  timestamp: "2026-02-04T06:02:47.376Z", type: "session_meta",
  payload: { id: "019c273f", cwd: "/Users/ycy/Projects/morning-claude" },
});
const userLine = JSON.stringify({
  timestamp: "2026-02-04T06:03:00.000Z", type: "event_msg",
  payload: { type: "user_message", message: "看看这个项目\n" },
});
const assistantLine = JSON.stringify({
  timestamp: "2026-02-04T06:03:10.000Z", type: "response_item",
  payload: { type: "message", role: "assistant",
    content: [{ type: "output_text", text: "This project is a CLI tool." }] },
});
const callLine = JSON.stringify({
  timestamp: "2026-02-04T06:03:05.000Z", type: "response_item",
  payload: { type: "function_call", name: "apply_patch", call_id: "c1",
    arguments: JSON.stringify({ input: "*** Begin Patch\n*** Update File: src/app.ts\n@@\n-a\n+b\n*** End Patch" }) },
});
const outputLine = JSON.stringify({
  timestamp: "2026-02-04T06:03:06.000Z", type: "response_item",
  payload: { type: "function_call_output", call_id: "c1", output: "Done!" },
});

describe("parseCodexLine", () => {
  it("parses user_message", () => {
    expect(parseCodexLine(userLine)[0]).toMatchObject({ type: "user_prompt", text: "看看这个项目\n" });
  });
  it("parses assistant message output_text", () => {
    expect(parseCodexLine(assistantLine)[0]).toMatchObject({ type: "assistant_msg", text: "This project is a CLI tool." });
  });
  it("parses function_call and extracts apply_patch files", () => {
    const [e] = parseCodexLine(callLine);
    expect(e).toMatchObject({ type: "tool_use", toolName: "apply_patch" });
    expect(e.filesTouched).toEqual(["src/app.ts"]);
  });
  it("parses function_call_output", () => {
    expect(parseCodexLine(outputLine)[0]).toMatchObject({ type: "tool_result", text: "Done!" });
  });
  it("skips reasoning/token_count/session_meta/malformed", () => {
    for (const t of ["reasoning", "token_count"]) {
      expect(parseCodexLine(JSON.stringify({ type: "event_msg", payload: { type: t } }))).toEqual([]);
    }
    expect(parseCodexLine(metaLine)).toEqual([]);
    expect(parseCodexLine("{broken")).toEqual([]);
  });
});

describe("parseCodexLine robustness", () => {
  it("returns [] for JSON that parses to a non-object", () => {
    expect(parseCodexLine("null")).toEqual([]);
    expect(parseCodexLine("true")).toEqual([]);
    expect(parseCodexLine("42")).toEqual([]);
    expect(parseCodexLine("[1,2]")).toEqual([]);
  });
  it("returns [] for non-object payload", () => {
    expect(parseCodexLine(JSON.stringify({ type: "event_msg", payload: "str" }))).toEqual([]);
    expect(parseCodexLine(JSON.stringify({ type: "response_item", payload: [1, 2] }))).toEqual([]);
    expect(parseCodexLine(JSON.stringify({ type: "response_item", payload: null }))).toEqual([]);
  });
  it("skips non-object elements in assistant message content", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "message", role: "assistant",
        content: [null, 42, "str", { type: "output_text", text: "ok" }] },
    });
    expect(parseCodexLine(line)).toEqual([
      { ts: "t", type: "assistant_msg", text: "ok", filesTouched: [] },
    ]);
  });
});

describe("parseCodexLine schema bound clamping", () => {
  it("clamps oversized toolName to 200 chars and ts to 64 chars", () => {
    const line = JSON.stringify({
      timestamp: "T".repeat(100), type: "response_item",
      payload: { type: "function_call", name: "X".repeat(250), arguments: "{}" },
    });
    const [e] = parseCodexLine(line);
    expect(e.toolName).toHaveLength(200);
    expect(e.ts).toHaveLength(64);
  });
  it("drops apply_patch file paths longer than 1024 chars", () => {
    const patch = `*** Begin Patch\n*** Update File: /a/${"x".repeat(1100)}\n*** End Patch`;
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "function_call", name: "apply_patch", call_id: "c1",
        arguments: JSON.stringify({ input: patch }) },
    });
    expect(parseCodexLine(line)[0].filesTouched).toEqual([]);
  });
  it("keeps 30k-truncated text well-formed across surrogate pairs", () => {
    // Leading "a" shifts the 30k cut into the middle of a surrogate pair.
    const line = JSON.stringify({
      timestamp: "t", type: "event_msg",
      payload: { type: "user_message", message: `a${"😀".repeat(15_000)}` },
    });
    const [e] = parseCodexLine(line);
    expect(e.text).toHaveLength(30_000);
    expect(e.text.isWellFormed()).toBe(true);
  });
});

describe("extractCodexMeta", () => {
  it("reads session id and cwd from session_meta", () => {
    expect(extractCodexMeta(metaLine)).toEqual({
      sessionId: "019c273f", projectPath: "/Users/ycy/Projects/morning-claude",
      ts: "2026-02-04T06:02:47.376Z",
    });
  });
  it("returns null otherwise", () => {
    expect(extractCodexMeta(userLine)).toBeNull();
  });
  it("returns null for non-object JSON and non-object payload", () => {
    expect(extractCodexMeta("null")).toBeNull();
    expect(extractCodexMeta("true")).toBeNull();
    expect(extractCodexMeta("[1,2]")).toBeNull();
    expect(extractCodexMeta("{broken")).toBeNull();
    expect(extractCodexMeta(JSON.stringify({ type: "session_meta", payload: "str" }))).toBeNull();
    expect(extractCodexMeta(JSON.stringify({ type: "session_meta", payload: [1] }))).toBeNull();
  });
  it("clamps oversized ts to 64 chars", () => {
    const line = JSON.stringify({
      timestamp: "T".repeat(100), type: "session_meta",
      payload: { id: "s1", cwd: "/p" },
    });
    expect(extractCodexMeta(line)?.ts).toHaveLength(64);
  });
});
