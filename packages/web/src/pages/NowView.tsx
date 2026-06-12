import { useCallback, useEffect, useState } from "react";
import { fetchNow, type NowSession } from "../api";
import { useLive } from "../useLive";
import { SessionCard } from "../components/SessionCard";

export function NowView() {
  const [sessions, setSessions] = useState<NowSession[]>([]);
  const reload = useCallback(() => { fetchNow().then((d) => setSessions(d.sessions)); }, []);
  useEffect(reload, [reload]);
  useLive(reload);

  const byMember = Map.groupBy(sessions, (s) => s.member_name);
  return (
    <div className="mx-auto max-w-5xl p-6">
      <h1 className="mb-6 text-xl font-semibold text-zinc-100">Team Now</h1>
      {sessions.length === 0 && <p className="text-zinc-500">No active sessions.</p>}
      {[...byMember].map(([member, list]) => (
        <section key={member} className="mb-6">
          <h2 className="mb-2 text-sm font-medium text-zinc-400">{member}</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {list.map((s) => <SessionCard key={s.id} s={s} />)}
          </div>
        </section>
      ))}
    </div>
  );
}
