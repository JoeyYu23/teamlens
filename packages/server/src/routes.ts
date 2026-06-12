import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { pool } from "./db.js";

const EventsQuery = z.object({
  after: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});
const HistoryQuery = z.object({
  member: z.coerce.number().int().optional(),
  project: z.string().max(1024).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

// O(n²·f) over active sessions; switch to an inverted file→sessions index
// if the active count grows.
export function computeOverlaps(
  rows: Array<{ id: string; files_touched_agg: string[] }>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const a of rows) {
    const files = new Set(a.files_touched_agg);
    out.set(a.id, rows
      .filter((b) => b.id !== a.id && b.files_touched_agg.some((f) => files.has(f)))
      .map((b) => b.id));
  }
  return out;
}

// Shared row shape for the now-view list and the single-session lookup.
const SESSION_SELECT = `
  select s.id, s.tool, s.project_path, s.git_branch, s.status, s.last_activity_at,
         m.name as member_name,
         coalesce(su.one_liner, '') as one_liner,
         coalesce(su.current_task, '') as current_task,
         coalesce(su.status_emoji, '🔧') as status_emoji,
         coalesce(su.files_touched_agg, '{}') as files_touched_agg,
         coalesce(su.decision_flags, '[]') as decision_flags
  from sessions s
  join members m on m.id = s.member_id
  left join summaries su on su.session_id = s.id`;

export function registerRoutes(app: FastifyInstance) {
  app.get("/api/now", async () => {
    // TODO: scope by team_id when reads get auth
    const r = await pool.query(`${SESSION_SELECT}
      where s.status in ('active', 'idle')
      order by s.last_activity_at desc`);
    const overlaps = computeOverlaps(r.rows);
    return { sessions: r.rows.map((row) => ({ ...row, overlapsWith: overlaps.get(row.id) ?? [] })) };
  });

  // Single session for the drill-down's pinned summary card; any status, so a
  // just-ended session's page keeps working.
  app.get("/api/sessions/:id", async (req, reply) => {
    const { id } = req.params as { id: string };
    const r = await pool.query(`${SESSION_SELECT} where s.id = $1`, [id]);
    if (r.rows.length === 0) return reply.code(404).send({ error: "not found" });
    return { session: r.rows[0] };
  });

  app.get("/api/sessions/:id/events", async (req, reply) => {
    const { id } = req.params as { id: string };
    // safeParse: a thrown ZodError has no statusCode, so the app error handler
    // would mask it as a 500; bad query params must surface as a 400 instead.
    const q = EventsQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "invalid query" });
    const r = await pool.query(
      "select id, ts, type, tool_name, text, files_touched from events where session_id=$1 and id > $2 order by id limit $3",
      [id, q.data.after, q.data.limit],
    );
    return { events: r.rows };
  });

  app.get("/api/history", async (req, reply) => {
    const parsed = HistoryQuery.safeParse(req.query);
    if (!parsed.success) return reply.code(400).send({ error: "invalid query" });
    const q = parsed.data;
    const conds = ["s.status = 'ended'"];
    const params: unknown[] = [];
    if (q.member !== undefined) { params.push(q.member); conds.push(`s.member_id = $${params.length}`); }
    if (q.project) { params.push(q.project); conds.push(`s.project_path = $${params.length}`); }
    params.push(q.pageSize, (q.page - 1) * q.pageSize);
    const r = await pool.query(`
      select s.*, m.name as member_name, coalesce(su.one_liner,'') as one_liner
      from sessions s join members m on m.id = s.member_id
      left join summaries su on su.session_id = s.id
      where ${conds.join(" and ")}
      order by s.last_activity_at desc, s.id desc
      limit $${params.length - 1} offset $${params.length}`, params);
    return { sessions: r.rows };
  });
}
