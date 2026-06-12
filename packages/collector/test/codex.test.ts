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
// Real Codex (~0.130.0) emits apply_patch as custom_tool_call with the patch
// text RAW in payload.input (shape verified against ~/.codex/sessions rollouts).
const customCallLine = JSON.stringify({
  timestamp: "2026-02-01T06:27:08.473Z", type: "response_item",
  payload: { type: "custom_tool_call", status: "completed",
    call_id: "call_pHBBooZmhHJKSjNfmskaD4CH", name: "apply_patch",
    input: "*** Begin Patch\n*** Update File: /Users/ycy/PersonalOS/02-Systems/生存系统.md\n@@\n-a\n+b\n*** End Patch" },
});
const customOutputLine = JSON.stringify({
  timestamp: "2026-02-01T06:27:08.530Z", type: "response_item",
  payload: { type: "custom_tool_call_output", call_id: "call_pHBBooZmhHJKSjNfmskaD4CH",
    output: '{"output":"Success. Updated the following files:\\nM 生存系统.md\\n","metadata":{"exit_code":0,"duration_seconds":0.1}}' },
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
  it("parses custom_tool_call apply_patch with raw payload.input", () => {
    const [e] = parseCodexLine(customCallLine);
    expect(e).toMatchObject({ type: "tool_use", toolName: "apply_patch" });
    expect(e.filesTouched).toEqual(["/Users/ycy/PersonalOS/02-Systems/生存系统.md"]);
    expect(e.text).toContain("*** Begin Patch");
  });
  it("parses custom_tool_call_output", () => {
    const [e] = parseCodexLine(customOutputLine);
    expect(e).toMatchObject({ type: "tool_result" });
    expect(e.text).toContain("Success. Updated the following files");
  });
  it("falls back to raw patch-text matching for non-JSON function_call arguments", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "function_call", name: "apply_patch", call_id: "c2",
        arguments: "*** Begin Patch\n*** Add File: src/new.ts\n+x\n*** End Patch" },
    });
    expect(parseCodexLine(line)[0].filesTouched).toEqual(["src/new.ts"]);
  });
  it("skips response_item message with role user", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "message", role: "user",
        content: [{ type: "output_text", text: "echoed input" }] },
    });
    expect(parseCodexLine(line)).toEqual([]);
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
  it("handles non-string custom_tool_call input without extracting files", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "custom_tool_call", name: "apply_patch", input: { nested: true } },
    });
    expect(parseCodexLine(line)[0]).toMatchObject({ type: "tool_use", text: "", filesTouched: [] });
  });
  it("treats non-string message/arguments/output as empty text", () => {
    const cases = [
      { type: "event_msg", payload: { type: "user_message", message: 42 } },
      { type: "response_item", payload: { type: "function_call", name: "x", arguments: { a: 1 } } },
      { type: "response_item", payload: { type: "function_call_output", output: ["x"] } },
      { type: "response_item", payload: { type: "custom_tool_call_output", output: 7 } },
    ];
    for (const c of cases) {
      expect(parseCodexLine(JSON.stringify({ timestamp: "t", ...c }))[0].text).toBe("");
    }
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
  it("clamps oversized custom_tool_call toolName to 200 chars", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "custom_tool_call", name: "X".repeat(250), input: "" },
    });
    expect(parseCodexLine(line)[0].toolName).toHaveLength(200);
  });
  it("drops custom_tool_call apply_patch file paths longer than 1024 chars", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "custom_tool_call", name: "apply_patch",
        input: `*** Begin Patch\n*** Update File: /a/${"x".repeat(1100)}\n*** End Patch` },
    });
    expect(parseCodexLine(line)[0].filesTouched).toEqual([]);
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
  it("caps extracted apply_patch files at 100", () => {
    const patch = [
      "*** Begin Patch",
      ...Array.from({ length: 101 }, (_, i) => `*** Update File: src/f${i}.ts`),
      "*** End Patch",
    ].join("\n");
    const line = JSON.stringify({
      timestamp: "t", type: "response_item",
      payload: { type: "custom_tool_call", name: "apply_patch", input: patch },
    });
    expect(parseCodexLine(line)[0].filesTouched).toHaveLength(100);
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
  it("clamps oversized sessionId and projectPath to schema bounds", () => {
    const line = JSON.stringify({
      timestamp: "t", type: "session_meta",
      payload: { id: "s".repeat(200), cwd: `/p/${"x".repeat(1100)}` },
    });
    const m = extractCodexMeta(line);
    expect(m?.sessionId).toHaveLength(128);
    expect(m?.projectPath).toHaveLength(1024);
  });
});
