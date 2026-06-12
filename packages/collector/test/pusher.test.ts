import { describe, it, expect, vi } from "vitest";
import { Pusher } from "../src/pusher.js";

const meta = {
  sessionId: "s1", tool: "claude_code" as const,
  projectPath: "/p", startedAt: "2026-06-12T00:00:00Z",
};
const meta2 = { ...meta, sessionId: "s2" };
const ev = { ts: "2026-06-12T00:00:01Z", type: "user_prompt" as const, text: "hi", filesTouched: [] };

function sessionOf(call: [string, { body?: unknown }]): string {
  return JSON.parse(call[1].body as string).session.sessionId;
}

describe("Pusher", () => {
  it("batches events per session and POSTs with auth header", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev, ev]);
    await p.flush();
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://srv/api/ingest");
    expect(init.headers.Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body).events).toHaveLength(2);
  });

  it("requeues on failure so the next flush retries", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    await p.flush();
    await p.flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });

  it("drops the batch on 4xx and still flushes other sessions", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockImplementation((_url: string, init: { body: string }) =>
      Promise.resolve(JSON.parse(init.body).session.sessionId === "s1"
        ? { ok: false, status: 400 }
        : { ok: true }));
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    p.enqueue(meta2, [ev]);
    await p.flush();
    // s1 rejected with 400, s2 still attempted in the same flush
    expect(fetchMock.mock.calls.map(sessionOf)).toEqual(["s1", "s2"]);
    expect(errSpy.mock.calls.some((c) =>
      String(c[0]).includes("400") && String(c[0]).includes("s1"))).toBe(true);
    await p.flush();
    // s1 batch was dropped, not requeued: nothing left to send
    expect(fetchMock).toHaveBeenCalledTimes(2);
    errSpy.mockRestore();
  });

  it("requeues on 5xx but does not head-of-line-block other sessions", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockImplementation((_url: string, init: { body: string }) =>
      Promise.resolve(JSON.parse(init.body).session.sessionId === "s1"
        ? { ok: false, status: 500 }
        : { ok: true }));
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    p.enqueue(meta2, [ev]);
    await p.flush();
    // s2 must be flushed in the same tick despite s1 failing
    expect(fetchMock.mock.calls.map(sessionOf)).toEqual(["s1", "s2"]);
    await p.flush();
    // s1 was requeued and retried on the next tick
    expect(fetchMock.mock.calls.map(sessionOf)).toEqual(["s1", "s2", "s1"]);
    errSpy.mockRestore();
  });

  it("caps each session queue at 5000 events, dropping the oldest", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, Array.from({ length: 5001 }, (_, i) => ({ ...ev, text: `e${i}` })));
    expect(p.pending("s1")).toBe(5000);
    await p.flush();
    const first = JSON.parse(fetchMock.mock.calls[0][1].body).events[0];
    expect(first.text).toBe("e1"); // e0 (the oldest) was dropped
    errSpy.mockRestore();
  });

  it("skips a flush tick while another flush is in flight", async () => {
    let resolveFetch!: (v: { ok: boolean }) => void;
    const fetchMock = vi.fn().mockImplementation(
      () => new Promise((r) => { resolveFetch = r; }));
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    const inFlight = p.flush();
    await p.flush(); // must return immediately without a second splice/fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolveFetch({ ok: true });
    await inFlight;
  });

  it("sends an abort signal so a hung server cannot wedge flushes forever", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    await p.flush();
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("rate-limits consecutive failure logs and logs recovery", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValue({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    await p.flush();
    await p.flush();
    await p.flush();
    expect(errSpy.mock.calls.filter((c) => String(c[0]).includes("will retry"))).toHaveLength(1);
    await p.flush();
    expect(errSpy.mock.calls.some((c) => String(c[0]).includes("recovered"))).toBe(true);
    errSpy.mockRestore();
  });
});
