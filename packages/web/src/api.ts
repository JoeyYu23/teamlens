export interface DecisionFlag { type: string; detail: string }
// One session row as served by GET /api/sessions/:id (any status, no overlap info).
export interface SessionDetail {
  id: string; tool: string; project_path: string; git_branch: string | null;
  status: "active" | "idle" | "ended"; last_activity_at: string; member_name: string;
  one_liner: string; current_task: string; status_emoji: string;
  files_touched_agg: string[]; decision_flags: DecisionFlag[];
}
export interface NowSession extends Omit<SessionDetail, "status"> {
  status: "active" | "idle";
  overlapsWith: string[];
}
export interface SessionEvent {
  id: number; ts: string; type: string; tool_name: string | null;
  text: string; files_touched: string[];
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, path: string) {
    super(`API request failed (${status}): ${path}`);
    this.name = "ApiError";
    this.status = status;
  }
}

const getJson = <T>(path: string): Promise<T> =>
  fetch(path).then((r) => {
    if (!r.ok) throw new ApiError(r.status, path);
    return r.json() as Promise<T>;
  });

export const fetchNow = (): Promise<{ sessions: NowSession[] }> =>
  getJson("/api/now");
export const fetchSession = (id: string): Promise<{ session: SessionDetail }> =>
  getJson(`/api/sessions/${id}`);
export const fetchEvents = (id: string, after = 0, limit = 200): Promise<{ events: SessionEvent[] }> =>
  getJson(`/api/sessions/${id}/events?after=${after}&limit=${limit}`);
export const fetchHistory = (params: URLSearchParams): Promise<{ sessions: NowSession[] }> =>
  getJson(`/api/history?${params}`);
