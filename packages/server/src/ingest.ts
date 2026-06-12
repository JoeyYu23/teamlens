import type { FastifyInstance } from "fastify";
import type { IngestBatch } from "@teamlens/shared";
import { IngestBatchSchema } from "@teamlens/shared";
import { pool } from "./db.js";

export async function authMember(token: string | undefined) {
  if (!token) return null;
  const r = await pool.query(
    "select id, team_id from members where collector_token = $1",
    [token.replace(/^Bearer /, "")],
  );
  return r.rows[0] ?? null;
}

function buildEventInsert(sessionId: string, events: IngestBatch["events"]) {
  const params: unknown[] = [];
  const rows = events.map((e) => {
    params.push(sessionId, e.ts, e.type, e.toolName ?? null, e.text, e.filesTouched);
    const base = params.length - 6;
    return `($${base + 1},$${base + 2},$${base + 3},$${base + 4},$${base + 5},$${base + 6})`;
  });
  return {
    text: `insert into events (session_id, ts, type, tool_name, text, files_touched) values ${rows.join(",")}`,
    params,
  };
}

export function registerIngest(app: FastifyInstance, onIngest?: (sessionId: string) => void) {
  app.post("/api/ingest", async (req, reply) => {
    const member = await authMember(req.headers.authorization);
    if (!member) return reply.code(401).send({ error: "unauthorized" });

    const parsed = IngestBatchSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: "invalid batch" });
    const { session, events } = parsed.data;

    const lastTs = events.at(-1)?.ts ?? session.startedAt;
    const client = await pool.connect();
    try {
      await client.query("begin");
      // The DO UPDATE ... WHERE clause guards against cross-member session
      // hijack: a conflicting session owned by another member updates 0 rows.
      const upserted = await client.query(
        `insert into sessions (id, team_id, member_id, tool, project_path, git_branch, status, started_at, last_activity_at)
         values ($1, $2, $3, $4, $5, $6, 'active', $7, $8)
         on conflict (id) do update
           set last_activity_at = greatest(excluded.last_activity_at, sessions.last_activity_at),
               status = 'active',
               git_branch = coalesce(excluded.git_branch, sessions.git_branch)
           where sessions.member_id = excluded.member_id
         returning id`,
        [session.sessionId, member.team_id, member.id, session.tool,
         session.projectPath, session.gitBranch ?? null, session.startedAt, lastTs],
      );
      if (upserted.rowCount === 0) {
        await client.query("rollback");
        return reply.code(403).send({ error: "forbidden" });
      }
      if (events.length > 0) {
        // TODO(idempotency): batches carry no idempotency key in the MVP, so a
        // collector retry after a lost response duplicates events. Accepted
        // consciously; revisit with a per-batch key + unique index if needed.
        const { text, params } = buildEventInsert(session.sessionId, events);
        await client.query(text, params);
      }
      await client.query(
        `insert into summaries (session_id, dirty) values ($1, true)
         on conflict (session_id) do update set dirty = true`,
        [session.sessionId],
      );
      // Recompute the aggregate unconditionally so the first batch populates
      // files_touched_agg too (the upsert's DO UPDATE branch alone would not).
      await client.query(
        `update summaries set files_touched_agg = (
           select coalesce(array_agg(distinct f), '{}')
           from events, unnest(files_touched) as f
           where session_id = $1
         ) where session_id = $1`,
        [session.sessionId],
      );
      await client.query("commit");
    } catch (err) {
      await client.query("rollback").catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    // A throwing broadcast callback must not turn a committed batch into a
    // 500 (the collector would retry and duplicate the already-stored events).
    try {
      onIngest?.(session.sessionId);
    } catch (err) {
      console.error("[ingest] onIngest callback failed", err);
    }
    return { ok: true, inserted: events.length };
  });
}
