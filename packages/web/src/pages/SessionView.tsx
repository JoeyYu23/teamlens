import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { fetchEvents, fetchSession, type SessionDetail, type SessionEvent } from "../api";
import { useLive } from "../useLive";
import { DecisionFlags } from "../components/SessionCard";

const styles: Record<string, string> = {
  user_prompt: "border-blue-700 bg-blue-950/40",
  assistant_msg: "border-zinc-700 bg-zinc-900",
  tool_use: "border-zinc-800 bg-zinc-900/50 text-zinc-400",
  tool_result: "border-zinc-800 bg-zinc-900/30 text-zinc-500",
};

// Text events longer than this render truncated behind a "show all" toggle.
const TEXT_CAP = 2000;
// Server max page size; the drain loop keeps fetching while pages come back full.
const PAGE_SIZE = 500;

// Memoized: event objects keep their identity across appends, so existing
// rows bail out of re-render when new events arrive.
const EventRow = memo(function EventRow({ e }: { e: SessionEvent }) {
  const [open, setOpen] = useState(false);
  const text = e.text ?? "";
  const isTool = e.type === "tool_use" || e.type === "tool_result";
  const capped = !isTool && text.length > TEXT_CAP;
  const collapsible = text.length > 0 && (isTool || capped);
  const showBody = text.length > 0 && (!isTool || open);
  return (
    <div className={`rounded border p-3 text-sm ${styles[e.type] ?? ""}`}>
      <div className="mb-1 text-xs text-zinc-500">
        {e.type}{e.tool_name ? ` · ${e.tool_name}` : ""} · {new Date(e.ts).toLocaleTimeString()}
      </div>
      {showBody && (
        <pre className="whitespace-pre-wrap break-words">
          {capped && !open ? `${text.slice(0, TEXT_CAP)}…` : text}
        </pre>
      )}
      {collapsible && (
        <button onClick={() => setOpen((o) => !o)} className="mt-1 text-xs underline">
          {open ? "hide" : `show${capped ? " all" : ""} (${text.length} chars)`}
        </button>
      )}
    </div>
  );
});

// Compact version of the now-view SessionCard, pinned above the timeline so
// the current summary stays visible while scrolling events.
function PinnedSummary({ s }: { s: SessionDetail }) {
  const repo = s.project_path.split("/").pop();
  return (
    <div className="sticky top-0 z-10 rounded-lg border border-zinc-700 bg-zinc-900 p-4">
      <div className="text-sm text-zinc-400">
        <span aria-hidden="true">{s.status_emoji}</span> {s.member_name} · {repo}
        {s.git_branch ? ` · ${s.git_branch}` : ""} · {s.status}
      </div>
      <div className="mt-1 text-zinc-100">{s.one_liner || "(summarizing…)"}</div>
      <DecisionFlags flags={s.decision_flags} />
    </div>
  );
}

function SessionTimeline({ id }: { id: string }) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const lastId = useRef(0);
  // Loads run strictly one at a time through this promise chain: a concurrent
  // fetch with the same `after` cursor (e.g. a WS message racing the initial
  // load) would otherwise append duplicate events. `lastId` only advances
  // inside the chain, before the next queued fetch starts.
  const queue = useRef(Promise.resolve());

  const loadMore = useCallback(() => {
    queue.current = queue.current.then(async () => {
      try {
        let fresh: SessionEvent[];
        do {
          const d = await fetchEvents(id, lastId.current, PAGE_SIZE);
          fresh = d.events ?? [];
          if (fresh.length > 0) {
            lastId.current = fresh[fresh.length - 1].id;
            setEvents((prev) => [...prev, ...fresh]);
          }
        } while (fresh.length === PAGE_SIZE);
        setFailed(false);
      } catch {
        // Transient API failure: keep the current timeline; the message below
        // only shows when there is nothing to keep.
        setFailed(true);
      }
    });
  }, [id]);

  const loadSummary = useCallback(() => {
    fetchSession(id)
      .then((d) => setSession(d.session))
      .catch(() => { /* transient API failure: keep previous card */ });
  }, [id]);

  useEffect(() => { loadMore(); loadSummary(); }, [loadMore, loadSummary]);
  useLive((msg) => {
    if (msg.sessionId !== id) return;
    loadMore();
    if (msg.type === "summary") loadSummary();
  });

  return (
    <div className="mx-auto max-w-3xl space-y-2 p-6">
      {session && <PinnedSummary s={session} />}
      {failed && events.length === 0 && (
        <p className="text-zinc-500">failed to load — retrying on next update</p>
      )}
      {events.map((e) => <EventRow key={e.id} e={e} />)}
    </div>
  );
}

export function SessionView() {
  const { id } = useParams<{ id: string }>();
  if (!id) return null;
  // Keyed by session id: navigating to another session remounts the timeline
  // with fresh state instead of resetting refs/state in an effect.
  return <SessionTimeline key={id} id={id} />;
}
