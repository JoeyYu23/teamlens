import { Link } from "react-router-dom";
import type { DecisionFlag, NowSession } from "../api";

// Shared by the now-view card and the drill-down's pinned summary card.
export function DecisionFlags({ flags }: { flags: DecisionFlag[] }) {
  return (
    <>
      {flags.map((d, i) => (
        <div key={i} className="mt-1 rounded bg-yellow-900/40 px-2 py-0.5 text-xs text-yellow-300">
          ⚠️ {d.detail}
        </div>
      ))}
    </>
  );
}

export function SessionCard({ s }: { s: NowSession }) {
  const repo = s.project_path.split("/").pop();
  return (
    <Link to={`/sessions/${s.id}`}
      className="block rounded-lg border border-zinc-700 bg-zinc-900 p-4 hover:border-zinc-500">
      <div className="text-sm text-zinc-400">
        <span aria-hidden="true">{s.status_emoji}</span> {s.member_name} · {repo}{s.git_branch ? ` · ${s.git_branch}` : ""}
      </div>
      <div className="mt-1 text-zinc-100">{s.one_liner || "(summarizing…)"}</div>
      {s.files_touched_agg.length > 0 && (
        <div className="mt-1 truncate text-xs text-zinc-500">
          📄 {s.files_touched_agg.slice(0, 3).map((f) => f.split("/").pop()).join(", ")}
          {s.files_touched_agg.length > 3 ? ` (+${s.files_touched_agg.length - 3})` : ""}
        </div>
      )}
      <DecisionFlags flags={s.decision_flags} />
      {s.overlapsWith.length > 0 && (
        <div className="mt-1 text-xs text-orange-400">⟡ file overlap with another session</div>
      )}
      <div className="mt-2 text-right text-xs text-zinc-500">
        {s.status} · {new Date(s.last_activity_at).toLocaleTimeString()}
      </div>
    </Link>
  );
}
