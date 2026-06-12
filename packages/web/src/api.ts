export interface NowSession {
  id: string; tool: string; project_path: string; git_branch: string | null;
  status: "active" | "idle"; last_activity_at: string; member_name: string;
  one_liner: string; current_task: string; status_emoji: string;
  files_touched_agg: string[]; decision_flags: Array<{ type: string; detail: string }>;
  overlapsWith: string[];
}
export interface SessionEvent {
  id: number; ts: string; type: string; tool_name: string | null;
  text: string; files_touched: string[];
}

export const fetchNow = (): Promise<{ sessions: NowSession[] }> =>
  fetch("/api/now").then((r) => r.json());
export const fetchEvents = (id: string, after = 0): Promise<{ events: SessionEvent[] }> =>
  fetch(`/api/sessions/${id}/events?after=${after}`).then((r) => r.json());
export const fetchHistory = (params: URLSearchParams): Promise<{ sessions: NowSession[] }> =>
  fetch(`/api/history?${params}`).then((r) => r.json());
