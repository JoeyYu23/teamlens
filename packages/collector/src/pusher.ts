import type { SessionEvent, SessionMeta } from "@teamlens/shared";

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status?: number }>;

export class Pusher {
  private queues = new Map<string, { meta: SessionMeta; events: SessionEvent[] }>();

  constructor(
    private serverUrl: string,
    private token: string,
    private fetchFn: FetchLike = fetch,
  ) {}

  enqueue(meta: SessionMeta, events: SessionEvent[]): void {
    const q = this.queues.get(meta.sessionId);
    if (q) q.events.push(...events);
    else this.queues.set(meta.sessionId, { meta, events: [...events] });
  }

  async flush(): Promise<void> {
    for (const [sid, { meta, events }] of [...this.queues]) {
      if (events.length === 0) { this.queues.delete(sid); continue; }
      const batch = events.splice(0, 500);
      try {
        const res = await this.fetchFn(`${this.serverUrl}/api/ingest`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
          body: JSON.stringify({ session: meta, events: batch }),
        });
        if (!res.ok) throw new Error(`ingest failed: ${res.status}`);
        if (events.length === 0) this.queues.delete(sid);
      } catch (err) {
        // Requeue at the front so ordering is preserved; stop this flush and
        // let the next tick retry (the server may be transiently down).
        events.unshift(...batch);
        console.error(`[pusher] ${sid}: ${String(err)} — will retry`);
        return;
      }
    }
  }
}
