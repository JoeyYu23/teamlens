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
});
