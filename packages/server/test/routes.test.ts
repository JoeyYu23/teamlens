import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { buildApp } from "../src/app.js";
import { pool } from "../src/db.js";

describe("read endpoints", () => {
  const app = buildApp();
  beforeAll(async () => {
    await pool.query("delete from events; delete from summaries; delete from sessions;");
    await pool.query(`
      insert into sessions values
        ('a1', 1, 1, 'claude_code', '/p1', 'main', 'active', now(), now()),
        ('a2', 1, 1, 'claude_code', '/p2', 'main', 'active', now(), now()),
        ('old', 1, 1, 'codex', '/p1', null, 'ended', now() - interval '2h', now() - interval '1h');
      insert into summaries (session_id, one_liner, files_touched_agg) values
        ('a1', 'fixing signup', '{"/p1/x.ts","/p1/y.ts"}'),
        ('a2', 'refactor auth', '{"/p1/x.ts"}');
      insert into events (session_id, ts, type, text) values
        ('a1', now(), 'user_prompt', 'hi'), ('a1', now(), 'assistant_msg', 'hello');
    `);
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("GET /api/now returns active sessions with summaries and overlap", async () => {
    const res = await app.inject({ url: "/api/now" });
    const body = res.json();
    expect(body.sessions).toHaveLength(2);
    const a1 = body.sessions.find((s: { id: string }) => s.id === "a1");
    expect(a1.one_liner).toBe("fixing signup");
    expect(a1.member_name).toBe("ycy");
    expect(a1.overlapsWith).toEqual(["a2"]);
  });

  it("GET /api/sessions/:id returns one session with summary regardless of status", async () => {
    const res = await app.inject({ url: "/api/sessions/a1" });
    expect(res.statusCode).toBe(200);
    const s = res.json().session;
    expect(s.one_liner).toBe("fixing signup");
    expect(s.member_name).toBe("ycy");
    expect(s.status_emoji).toBe("🔧");
    const ended = await app.inject({ url: "/api/sessions/old" });
    expect(ended.statusCode).toBe(200);
    expect(ended.json().session.status).toBe("ended");
    const missing = await app.inject({ url: "/api/sessions/nope" });
    expect(missing.statusCode).toBe(404);
  });

  it("GET /api/sessions/:id/events paginates", async () => {
    const res = await app.inject({ url: "/api/sessions/a1/events?limit=1" });
    expect(res.json().events).toHaveLength(1);
  });

  it("GET /api/history returns ended sessions only", async () => {
    const res = await app.inject({ url: "/api/history" });
    expect(res.json().sessions.map((s: { id: string }) => s.id)).toEqual(["old"]);
  });

  it("GET /api/history filters by member and project with pagination", async () => {
    const res = await app.inject({
      url: "/api/history?member=1&project=/p1&page=1&pageSize=10",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().sessions.map((s: { id: string }) => s.id)).toEqual(["old"]);
    const miss = await app.inject({ url: "/api/history?member=1&project=/nope" });
    expect(miss.json().sessions).toEqual([]);
  });

  it("returns 400 (not 500) on invalid query params", async () => {
    const ev = await app.inject({ url: "/api/sessions/a1/events?limit=9999" });
    expect(ev.statusCode).toBe(400);
    expect(ev.json()).toEqual({ error: "invalid query" });
    const hist = await app.inject({ url: "/api/history?page=zero" });
    expect(hist.statusCode).toBe(400);
    expect(hist.json()).toEqual({ error: "invalid query" });
  });
});
