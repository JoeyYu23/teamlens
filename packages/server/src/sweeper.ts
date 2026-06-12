import { pool } from "./db.js";

// State machine: active --quiet 5 min--> idle --quiet 30 min--> ended.
// An active session quiet for 30+ min jumps straight to ended (CASE checks
// the 30-minute threshold first). Idle sessions quiet 5-30 min match neither
// WHERE branch, so they are left untouched.
export async function sweepSessions(): Promise<string[]> {
  const r = await pool.query(`
    update sessions set status = case
      when last_activity_at < now() - interval '30 minutes' then 'ended'
      else 'idle'
    end
    where (status = 'active' and last_activity_at < now() - interval '5 minutes')
       or (status in ('active','idle') and last_activity_at < now() - interval '30 minutes')
    returning id`);
  return r.rows.map((x) => x.id);
}
