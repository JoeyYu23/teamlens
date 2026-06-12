import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { fetchEvents, type SessionEvent } from "../api";
import { useLive } from "../useLive";

const styles: Record<string, string> = {
  user_prompt: "border-blue-700 bg-blue-950/40",
  assistant_msg: "border-zinc-700 bg-zinc-900",
  tool_use: "border-zinc-800 bg-zinc-900/50 text-zinc-400",
  tool_result: "border-zinc-800 bg-zinc-900/30 text-zinc-500",
};

// Text events longer than this render truncated behind a "show all" toggle.
const TEXT_CAP = 2000;

function EventRow({ e }: { e: SessionEvent }) {
  const [open, setOpen] = useState(false);
  const text = e.text ?? "";
  const isTool = e.type === "tool_use" || e.type === "tool_result";
  const capped = !isTool && text.length > TEXT_CAP;
  return (
    <div className={`rounded border p-3 text-sm ${styles[e.type] ?? ""}`}>
      <div className="mb-1 text-xs text-zinc-500">
        {e.type}{e.tool_name ? ` · ${e.tool_name}` : ""} · {new Date(e.ts).toLocaleTimeString()}
      </div>
      {isTool && !open ? (
        <button onClick={() => setOpen(true)} className="text-xs underline">
          show ({text.length} chars)
        </button>
      ) : (
        <>
          <pre className="whitespace-pre-wrap break-words">
            {capped && !open ? `${text.slice(0, TEXT_CAP)}…` : text}
          </pre>
          {capped && !open && (
            <button onClick={() => setOpen(true)} className="mt-1 text-xs underline">
              show all ({text.length} chars)
            </button>
          )}
        </>
      )}
    </div>
  );
}

function SessionTimeline({ id }: { id: string }) {
  const [events, setEvents] = useState<SessionEvent[]>([]);
  const lastId = useRef(0);
  // Loads run strictly one at a time through this promise chain: a concurrent
  // fetch with the same `after` cursor (e.g. a WS message racing the initial
  // load) would otherwise append duplicate events. `lastId` only advances
  // inside the chain, before the next queued fetch starts.
  const queue = useRef(Promise.resolve());

  const loadMore = useCallback(() => {
    queue.current = queue.current.then(async () => {
      try {
        const d = await fetchEvents(id, lastId.current);
        const fresh = d.events ?? [];
        if (fresh.length > 0) {
          lastId.current = fresh[fresh.length - 1].id;
          setEvents((prev) => [...prev, ...fresh]);
        }
      } catch {
        /* transient API failure: keep current timeline */
      }
    });
  }, [id]);

  useEffect(() => { loadMore(); }, [loadMore]);
  useLive((msg) => { if (msg.sessionId === id) loadMore(); });

  return (
    <div className="mx-auto max-w-3xl space-y-2 p-6">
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
