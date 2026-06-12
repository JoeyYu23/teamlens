import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { buildSummaryInput, fallbackCard, summarizeSession, runSummarySweep } from "../src/summarizer.js";
import { pool } from "../src/db.js";

const events = [
  { type: "user_prompt", text: "fix signup race condition", tool_name: null, files_touched: [] },
  { type: "tool_use", text: '{"file_path":"/p/signup.ts"}', tool_name: "Edit", files_touched: ["/p/signup.ts"] },
  { type: "assistant_msg", text: "Added a mutex around the handler. ".repeat(50), tool_name: null, files_touched: [] },
];

const validCard = {
  one_liner: "fixing the signup race",
  current_task: "adding a mutex",
  status_emoji: "🔧",
  decision_flags: [{ type: "public_api_change", detail: "signup handler signature changed" }],
};

describe("buildSummaryInput", () => {
  it("includes previous summary and trims long assistant text to 500 chars", () => {
    const input = buildSummaryInput("was: starting", events);
    expect(input).toContain("was: starting");
    expect(input).toContain("fix signup race condition");
    const assistantPart = input.split("\n").find((l) => l.includes("Added a mutex"));
    expect(assistantPart!.length).toBeLessThan(600);
  });
});

describe("fallbackCard", () => {
  it("uses last user prompt", () => {
    const card = fallbackCard(events);
    expect(card.one_liner).toContain("fix signup race condition");
    expect(card.decision_flags).toEqual([]);
  });
});

describe("summarizeSession", () => {
  it("returns the model card when the call succeeds", async () => {
    const card = await summarizeSession("prev", events, vi.fn().mockResolvedValue(validCard));
    expect(card).toEqual(validCard);
  });

  it("returns fallback when the model call fails", async () => {
    const card = await summarizeSession("prev", events, vi.fn().mockRejectedValue(new Error("api down")));
    expect(card.one_liner).toContain("fix signup race condition");
  });

  it("returns fallback when the model output fails schema validation", async () => {
    const bad = { ...validCard, decision_flags: [{ type: "made_up_flag", detail: "x" }] };
    const card = await summarizeSession("prev", events, vi.fn().mockResolvedValue(bad));
    expect(card.one_liner).toContain("fix signup race condition");
    expect(card.decision_flags).toEqual([]);
  });

  it("returns fallback when the model output exceeds max lengths", async () => {
    const bad = { ...validCard, one_liner: "x".repeat(201) };
    const card = await summarizeSession("prev", events, vi.fn().mockResolvedValue(bad));
    expect(card.one_liner).toContain("fix signup race condition");
  });
});

describe("runSummarySweep", () => {
  beforeAll(async () => {
    await pool.query("delete from events; delete from summaries; delete from sessions;");
    await pool.query(`insert into sessions values
      ('sw1', 1, 1, 'claude_code', '/p', null, 'active', now(), now()),
      ('sw2', 1, 1, 'claude_code', '/p', null, 'active', now(), now())`);
  });
  afterAll(async () => { await pool.end(); });

  beforeEach(async () => {
    await pool.query("delete from events; delete from summaries;");
    await pool.query(`insert into summaries (session_id, one_liner, dirty, updated_at) values
      ('sw1', 'prev card', true, now() - interval '1 hour'),
      ('sw2', '', true, now() - interval '1 hour')`);
    await pool.query(`insert into events (session_id, ts, type, text) values
      ('sw1', now(), 'user_prompt', 'fix signup race condition'),
      ('sw2', now(), 'user_prompt', 'refactor auth')`);
  });

  it("writes the model card, clears dirty, and notifies per session", async () => {
    const onUpdated = vi.fn();
    await runSummarySweep(onUpdated, vi.fn().mockResolvedValue(validCard));
    const r = await pool.query("select session_id, one_liner, dirty, decision_flags from summaries order by session_id");
    expect(r.rows[0].one_liner).toBe(validCard.one_liner);
    expect(r.rows[0].dirty).toBe(false);
    expect(r.rows[0].decision_flags).toEqual(validCard.decision_flags);
    expect(r.rows[1].dirty).toBe(false);
    expect(onUpdated.mock.calls.map((c) => c[0]).sort()).toEqual(["sw1", "sw2"]);
  });

  it("writes the fallback card and still clears dirty when the model fails", async () => {
    await runSummarySweep(undefined, vi.fn().mockRejectedValue(new Error("api down")));
    const r = await pool.query("select one_liner, dirty from summaries where session_id = 'sw1'");
    expect(r.rows[0].one_liner).toContain("fix signup race condition");
    expect(r.rows[0].dirty).toBe(false);
  });

  it("skips dirty sessions with no new events without blocking others", async () => {
    await pool.query("delete from events where session_id = 'sw1'");
    const onUpdated = vi.fn();
    await runSummarySweep(onUpdated, vi.fn().mockResolvedValue(validCard));
    const r = await pool.query("select session_id, dirty from summaries order by session_id");
    expect(r.rows[0].dirty).toBe(true); // sw1: nothing to summarize, stays dirty
    expect(r.rows[1].dirty).toBe(false); // sw2 still swept
    expect(onUpdated.mock.calls.map((c) => c[0])).toEqual(["sw2"]);
  });
});
