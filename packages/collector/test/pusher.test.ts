import { describe, it, expect, vi } from "vitest";
import { Pusher } from "../src/pusher.js";

const meta = {
  sessionId: "s1", tool: "claude_code" as const,
  projectPath: "/p", startedAt: "2026-06-12T00:00:00Z",
};
const ev = { ts: "2026-06-12T00:00:01Z", type: "user_prompt" as const, text: "hi", filesTouched: [] };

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
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({ ok: true });
    const p = new Pusher("http://srv", "tok", fetchMock);
    p.enqueue(meta, [ev]);
    await p.flush();
    await p.flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
