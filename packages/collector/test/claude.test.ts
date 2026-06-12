import { describe, it, expect } from "vitest";
import { parseClaudeLine, extractClaudeMeta } from "../src/parsers/claude.js";

const userLine = JSON.stringify({
  type: "user", cwd: "/Users/ycy/teamlens", sessionId: "s1", gitBranch: "main",
  timestamp: "2026-06-12T15:04:33.392Z",
  message: { role: "user", content: "fix the signup bug" },
});

const assistantLine = JSON.stringify({
  type: "assistant", cwd: "/Users/ycy/teamlens", sessionId: "s1",
  timestamp: "2026-06-12T15:05:00.000Z",
  message: { role: "assistant", content: [
    { type: "thinking", thinking: "secret reasoning" },
    { type: "text", text: "I'll fix it now." },
    { type: "tool_use", id: "t1", name: "Edit",
      input: { file_path: "/Users/ycy/teamlens/signup.ts", old_string: "a", new_string: "b" } },
  ]},
});

const toolResultLine = JSON.stringify({
  type: "user", sessionId: "s1", timestamp: "2026-06-12T15:05:02.000Z",
  message: { role: "user", content: [
    { type: "tool_result", tool_use_id: "t1", content: "File updated" },
  ]},
});

describe("parseClaudeLine", () => {
  it("parses a plain user prompt", () => {
    expect(parseClaudeLine(userLine)).toEqual([
      { ts: "2026-06-12T15:04:33.392Z", type: "user_prompt", text: "fix the signup bug", filesTouched: [] },
    ]);
  });
  it("parses assistant text + tool_use, skips thinking, extracts edited file", () => {
    const events = parseClaudeLine(assistantLine);
    expect(events.map((e) => e.type)).toEqual(["assistant_msg", "tool_use"]);
    expect(events[1].toolName).toBe("Edit");
    expect(events[1].filesTouched).toEqual(["/Users/ycy/teamlens/signup.ts"]);
    expect(events[1].text).not.toContain("old_string");
  });
  it("parses tool_result blocks", () => {
    expect(parseClaudeLine(toolResultLine)[0]).toMatchObject({ type: "tool_result", text: "File updated" });
  });
  it("skips meta, sidechain, non-message and malformed lines", () => {
    expect(parseClaudeLine(JSON.stringify({ type: "user", isMeta: true, message: { content: "x" } }))).toEqual([]);
    expect(parseClaudeLine(JSON.stringify({ type: "assistant", isSidechain: true, message: { content: [] } }))).toEqual([]);
    expect(parseClaudeLine(JSON.stringify({ type: "permission-mode" }))).toEqual([]);
    expect(parseClaudeLine("not json")).toEqual([]);
  });
});

describe("parseClaudeLine robustness", () => {
  it("returns [] for JSON that parses to a non-object", () => {
    expect(parseClaudeLine("null")).toEqual([]);
    expect(parseClaudeLine("true")).toEqual([]);
    expect(parseClaudeLine("42")).toEqual([]);
    expect(parseClaudeLine("[1,2]")).toEqual([]);
  });
  it("skips non-object elements in message.content", () => {
    const line = JSON.stringify({
      type: "assistant", timestamp: "t",
      message: { content: [null, 42, "str", { type: "text", text: "ok" }] },
    });
    expect(parseClaudeLine(line)).toEqual([
      { ts: "t", type: "assistant_msg", text: "ok", filesTouched: [] },
    ]);
  });
  it("ignores non-object tool_use input", () => {
    const line = JSON.stringify({
      type: "assistant", timestamp: "t",
      message: { content: [{ type: "tool_use", name: "Edit", input: "not an object" }] },
    });
    expect(parseClaudeLine(line)[0]).toMatchObject({ type: "tool_use", text: "{}", filesTouched: [] });
  });
});

describe("parseClaudeLine schema bound clamping", () => {
  it("clamps oversized toolName to 200 chars and ts to 64 chars", () => {
    const line = JSON.stringify({
      type: "assistant", timestamp: "T".repeat(100),
      message: { content: [{ type: "tool_use", name: "X".repeat(250), input: {} }] },
    });
    const [e] = parseClaudeLine(line);
    expect(e.toolName).toHaveLength(200);
    expect(e.ts).toHaveLength(64);
  });
  it("drops edited file paths longer than 1024 chars", () => {
    const line = JSON.stringify({
      type: "assistant", timestamp: "t",
      message: { content: [{ type: "tool_use", name: "Write", input: { file_path: `/a/${"x".repeat(1100)}` } }] },
    });
    expect(parseClaudeLine(line)[0].filesTouched).toEqual([]);
  });
  it("keeps digest-trimmed strings well-formed across surrogate pairs", () => {
    // Leading "a" shifts the 200-char cut into the middle of a surrogate pair.
    const line = JSON.stringify({
      type: "assistant", timestamp: "t",
      message: { content: [{ type: "tool_use", name: "Bash", input: { command: `a${"😀".repeat(150)}` } }] },
    });
    const [e] = parseClaudeLine(line);
    expect(e.text.isWellFormed()).toBe(true);
  });
  it("keeps 30k-truncated text well-formed across surrogate pairs", () => {
    const line = JSON.stringify({
      type: "assistant", timestamp: "t",
      message: { content: [{ type: "text", text: `a${"😀".repeat(15_000)}` }] },
    });
    const [e] = parseClaudeLine(line);
    expect(e.text).toHaveLength(30_000);
    expect(e.text.isWellFormed()).toBe(true);
  });
});

describe("extractClaudeMeta", () => {
  it("pulls session metadata from a message line", () => {
    expect(extractClaudeMeta(userLine)).toEqual({
      sessionId: "s1", projectPath: "/Users/ycy/teamlens",
      gitBranch: "main", ts: "2026-06-12T15:04:33.392Z",
    });
  });
  it("returns null for non-message lines", () => {
    expect(extractClaudeMeta(JSON.stringify({ type: "mode" }))).toBeNull();
  });
  it("returns null for JSON that parses to a non-object", () => {
    expect(extractClaudeMeta("null")).toBeNull();
    expect(extractClaudeMeta("true")).toBeNull();
    expect(extractClaudeMeta("[1]")).toBeNull();
  });
  it("clamps oversized sessionId, projectPath, and gitBranch to schema bounds", () => {
    const line = JSON.stringify({
      type: "user", sessionId: "s".repeat(200), cwd: `/p/${"x".repeat(1100)}`,
      gitBranch: "b".repeat(300), timestamp: "t", message: { content: "hi" },
    });
    const m = extractClaudeMeta(line);
    expect(m?.sessionId).toHaveLength(128);
    expect(m?.projectPath).toHaveLength(1024);
    expect(m?.gitBranch).toHaveLength(256);
  });
});
