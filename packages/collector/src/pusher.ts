import type { SessionEvent, SessionMeta } from "@teamlens/shared";

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status?: number }>;

interface Queue {
  meta: SessionMeta;
  events: SessionEvent[];
  dropped?: number;
  dropLogged?: boolean;
}

const MAX_BATCH = 500;
// Bound memory if the server is down for a long time: keep the newest events.
const MAX_QUEUE = 5_000;
const FETCH_TIMEOUT_MS = 10_000;
// With a 2s flush tick this logs roughly once per minute while the server is down.
const FAILURE_LOG_EVERY = 30;

export class Pusher {
  private queues = new Map<string, Queue>();
  private flushing = false;
  private consecutiveFailures = 0;

  constructor(
    private serverUrl: string,
    private token: string,
    private fetchFn: FetchLike = fetch,
  ) {}

  enqueue(meta: SessionMeta, events: SessionEvent[]): void {
    let q = this.queues.get(meta.sessionId);
    if (!q) {
      q = { meta, events: [] };
      this.queues.set(meta.sessionId, q);
    }
    q.events.push(...events);
    const excess = q.events.length - MAX_QUEUE;
    if (excess > 0) {
      q.events.splice(0, excess);
      q.dropped = (q.dropped ?? 0) + excess;
      // Log once per session, not per tick: an overflowing session would
      // otherwise spam a line on every enqueue while the server is down.
      if (!q.dropLogged) {
        q.dropLogged = true;
        console.error(
          `[pusher] ${meta.sessionId}: queue cap ${MAX_QUEUE} hit, dropped ${q.dropped} oldest events`,
        );
      }
    }
  }

  /** Number of queued events for a session (exposed for tests). */
  pending(sessionId: string): number {
    return this.queues.get(sessionId)?.events.length ?? 0;
  }

  async flush(): Promise<void> {
    // A slow/hung server must not let interval ticks overlap and double-send.
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (const [sid, q] of [...this.queues]) {
        await this.flushSession(sid, q);
      }
    } finally {
      this.flushing = false;
    }
  }

  // One session failing must not head-of-line-block the others, so this
  // always returns (requeue or drop) and the flush loop continues.
  private async flushSession(sid: string, q: Queue): Promise<void> {
    if (q.events.length === 0) {
      this.queues.delete(sid);
      return;
    }
    const batch = q.events.splice(0, MAX_BATCH);
    try {
      const res = await this.fetchFn(`${this.serverUrl}/api/ingest`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ session: q.meta, events: batch }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        // 4xx: the server rejected the batch as invalid — retrying can never
        // succeed, so drop it instead of poisoning the queue forever.
        if (res.status !== undefined && res.status >= 400 && res.status < 500) {
          console.error(`[pusher] ${sid}: dropped batch of ${batch.length} (HTTP ${res.status})`);
          return;
        }
        throw new Error(`ingest failed: ${res.status}`);
      }
      this.recordSuccess();
      if (q.events.length === 0) this.queues.delete(sid);
    } catch (err) {
      // Transient (network error / 5xx / timeout): requeue at the front so
      // ordering is preserved and the next tick retries.
      q.events.unshift(...batch);
      this.recordFailure(sid, err);
    }
  }

  private recordSuccess(): void {
    if (this.consecutiveFailures > 0) {
      console.error(`[pusher] recovered after ${this.consecutiveFailures} failed attempts`);
      this.consecutiveFailures = 0;
    }
  }

  private recordFailure(sid: string, err: unknown): void {
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures === 1 || this.consecutiveFailures % FAILURE_LOG_EVERY === 0) {
      console.error(
        `[pusher] ${sid}: ${String(err)} — will retry (failure #${this.consecutiveFailures})`,
      );
    }
  }
}
