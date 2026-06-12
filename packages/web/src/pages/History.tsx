import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { fetchHistory, type NowSession } from "../api";

export function History() {
  const [sessions, setSessions] = useState<NowSession[]>([]);
  const [failed, setFailed] = useState(false);
  const [project, setProject] = useState("");

  // Debounced fetch: the cleanup cancels both the pending timer (keystroke
  // within 300ms) and any in-flight response from a stale filter value.
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      const p = new URLSearchParams();
      if (project) p.set("project", project);
      fetchHistory(p)
        .then((d) => {
          if (cancelled) return;
          setSessions(d.sessions ?? []);
          setFailed(false);
        })
        .catch(() => {
          // Transient API failure: keep the current list; the message below
          // only shows when there is nothing to keep.
          if (!cancelled) setFailed(true);
        });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [project]);

  return (
    <div className="mx-auto max-w-3xl p-6">
      <input value={project} onChange={(e) => setProject(e.target.value)}
        placeholder="exact project path (e.g. /Users/x/proj)"
        aria-label="Filter sessions by exact project path"
        className="mb-4 w-full rounded border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200" />
      {failed && sessions.length === 0 && (
        <p className="text-zinc-500">failed to load — edit the filter to retry</p>
      )}
      {sessions.map((s) => (
        <Link key={s.id} to={`/sessions/${s.id}`}
          className="mb-2 block rounded border border-zinc-800 p-3 text-sm hover:border-zinc-600">
          <span className="text-zinc-400">{s.member_name} · {s.project_path.split("/").pop()}</span>
          <span className="ml-2 text-zinc-200">{s.one_liner || "(no summary)"}</span>
          <span className="float-right text-xs text-zinc-500">{new Date(s.last_activity_at).toLocaleString()}</span>
        </Link>
      ))}
    </div>
  );
}
