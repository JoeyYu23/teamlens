import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { sweepSessions } from "../src/sweeper.js";
import { pool } from "../src/db.js";

describe("sweepSessions", () => {
  beforeAll(async () => {
    await pool.query("delete from events; delete from summaries; delete from sessions;");
    await pool.query(`insert into sessions values
      ('fresh', 1, 1, 'claude_code', '/p', null, 'active', now(), now()),
      ('quiet', 1, 1, 'claude_code', '/p', null, 'active', now(), now() - interval '6 minutes'),
      ('dead',  1, 1, 'claude_code', '/p', null, 'idle',   now(), now() - interval '31 minutes')`);
  });
  afterAll(async () => { await pool.end(); });

  it("transitions quiet→idle and dead→ended, returns changed ids", async () => {
    const changed = await sweepSessions();
    expect(changed.sort()).toEqual(["dead", "quiet"]);
    const r = await pool.query("select id, status from sessions order by id");
    expect(Object.fromEntries(r.rows.map((x) => [x.id, x.status]))).toEqual({
      fresh: "active", quiet: "idle", dead: "ended",
    });
  });
});
