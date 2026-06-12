import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/app.js";
import { pool } from "../src/db.js";

const batch = {
  session: {
    sessionId: "test-s1", tool: "claude_code",
    projectPath: "/p", gitBranch: "main", startedAt: "2026-06-12T00:00:00Z",
  },
  events: [
    { ts: "2026-06-12T00:00:01Z", type: "user_prompt", text: "hello", filesTouched: [] },
    { ts: "2026-06-12T00:00:02Z", type: "tool_use", toolName: "Edit",
      text: "{}", filesTouched: ["/p/a.ts"] },
  ],
};

// NOTE: tests in this suite are order-coupled — they run sequentially and
// build on the database state left by earlier tests (the test-s1 lifecycle).
describe("POST /api/ingest", () => {
  const app = buildApp();
  beforeAll(async () => {
    await pool.query("delete from events; delete from summaries; delete from sessions;");
    await pool.query(
      `insert into members (team_id, name, collector_token)
       values (1, 'other', 'dev-token-other')
       on conflict (collector_token) do nothing`,
    );
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("rejects missing token", async () => {
    const res = await app.inject({ method: "POST", url: "/api/ingest", payload: batch });
    expect(res.statusCode).toBe(401);
  });

  it("rejects unknown token", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: batch,
      headers: { authorization: "Bearer no-such-token" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("persists session, events, and dirty summary", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: batch,
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(200);
    const s = await pool.query("select * from sessions where id='test-s1'");
    expect(s.rows[0].status).toBe("active");
    const e = await pool.query("select count(*)::int as n from events where session_id='test-s1'");
    expect(e.rows[0].n).toBe(2);
    const sum = await pool.query("select dirty from summaries where session_id='test-s1'");
    expect(sum.rows[0].dirty).toBe(true);
  });

  it("populates files_touched_agg on the first ingest", async () => {
    const sum = await pool.query(
      "select files_touched_agg from summaries where session_id='test-s1'",
    );
    expect(sum.rows[0].files_touched_agg).toEqual(["/p/a.ts"]);
  });

  it("second batch advances activity, keeps git_branch, dedupes files agg", async () => {
    const batch2 = {
      session: { ...batch.session, gitBranch: undefined },
      events: [
        { ts: "2026-06-12T00:01:00Z", type: "tool_use", toolName: "Edit",
          text: "{}", filesTouched: ["/p/a.ts", "/p/b.ts"] },
      ],
    };
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: batch2,
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(200);
    const s = await pool.query(
      "select git_branch, last_activity_at from sessions where id='test-s1'",
    );
    expect(s.rows[0].git_branch).toBe("main");
    expect(new Date(s.rows[0].last_activity_at).getTime())
      .toBe(new Date("2026-06-12T00:01:00Z").getTime());
    const sum = await pool.query(
      "select files_touched_agg from summaries where session_id='test-s1'",
    );
    expect([...sum.rows[0].files_touched_agg].sort()).toEqual(["/p/a.ts", "/p/b.ts"]);
  });

  it("does not regress last_activity_at on an older retried batch", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: batch, // last ts 00:00:02 < 00:01:00
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(200);
    const s = await pool.query("select last_activity_at from sessions where id='test-s1'");
    expect(new Date(s.rows[0].last_activity_at).getTime())
      .toBe(new Date("2026-06-12T00:01:00Z").getTime());
  });

  it("rejects invalid batch shape", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: { junk: 1 },
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects a batch with more than 500 events", async () => {
    const big = {
      session: batch.session,
      events: Array.from({ length: 501 }, () => ({
        ts: "2026-06-12T00:00:01Z", type: "user_prompt", text: "x", filesTouched: [],
      })),
    };
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: big,
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("rejects another member posting to an existing session (403)", async () => {
    const before = await pool.query(
      "select count(*)::int as n from events where session_id='test-s1'",
    );
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: batch,
      headers: { authorization: "Bearer dev-token-other" },
    });
    expect(res.statusCode).toBe(403);
    const after = await pool.query(
      "select count(*)::int as n from events where session_id='test-s1'",
    );
    expect(after.rows[0].n).toBe(before.rows[0].n);
  });

  it("masks database errors as a generic 500", async () => {
    const bad = {
      session: { ...batch.session, sessionId: "test-err" },
      // passes zod (ts is just a string) but fails the Postgres timestamptz cast
      events: [{ ts: "not-a-timestamp", type: "user_prompt", text: "x", filesTouched: [] }],
    };
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: bad,
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "internal" });
    expect(res.body).not.toMatch(/timestamp|syntax|postgres/i);
  });

  it("still returns 200 when the onIngest callback throws", async () => {
    const app2 = buildApp(() => { throw new Error("boom"); });
    try {
      const cb = {
        session: { ...batch.session, sessionId: "test-cb" },
        events: batch.events,
      };
      const res = await app2.inject({
        method: "POST", url: "/api/ingest", payload: cb,
        headers: { authorization: "Bearer dev-token-ycy" },
      });
      expect(res.statusCode).toBe(200);
    } finally {
      await app2.close();
    }
  });
});
