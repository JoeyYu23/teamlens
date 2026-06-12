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

describe("POST /api/ingest", () => {
  const app = buildApp();
  beforeAll(async () => {
    await pool.query("delete from events; delete from summaries; delete from sessions;");
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("rejects missing token", async () => {
    const res = await app.inject({ method: "POST", url: "/api/ingest", payload: batch });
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

  it("rejects invalid batch shape", async () => {
    const res = await app.inject({
      method: "POST", url: "/api/ingest", payload: { junk: 1 },
      headers: { authorization: "Bearer dev-token-ycy" },
    });
    expect(res.statusCode).toBe(400);
  });
});
