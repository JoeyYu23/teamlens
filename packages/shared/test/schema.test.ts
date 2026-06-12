import { describe, it, expect } from "vitest";
import { IngestBatchSchema } from "../src/index.js";

const validBatch = {
  session: {
    sessionId: "b9047713-ba0d-44dc-b397-8ce8e65c0b45",
    tool: "claude_code",
    projectPath: "/Users/ycy/teamlens",
    gitBranch: "main",
    startedAt: "2026-06-12T15:04:33.392Z",
  },
  events: [
    {
      ts: "2026-06-12T15:04:33.392Z",
      type: "user_prompt",
      text: "fix the signup bug",
      filesTouched: [],
    },
    {
      ts: "2026-06-12T15:04:40.000Z",
      type: "tool_use",
      toolName: "Edit",
      text: '{"file_path":"/x/signup.ts"}',
      filesTouched: ["/x/signup.ts"],
    },
  ],
};

describe("IngestBatchSchema", () => {
  it("accepts a valid batch", () => {
    expect(IngestBatchSchema.parse(validBatch).events).toHaveLength(2);
  });
  it("rejects unknown tool", () => {
    const bad = { ...validBatch, session: { ...validBatch.session, tool: "cursor" } };
    expect(() => IngestBatchSchema.parse(bad)).toThrow();
  });
  it("rejects oversized text", () => {
    const bad = {
      ...validBatch,
      events: [{ ...validBatch.events[0], text: "x".repeat(30001) }],
    };
    expect(() => IngestBatchSchema.parse(bad)).toThrow();
  });
  it("rejects batches over 500 events", () => {
    const bad = { ...validBatch, events: Array(501).fill(validBatch.events[0]) };
    expect(() => IngestBatchSchema.parse(bad)).toThrow();
  });
});
