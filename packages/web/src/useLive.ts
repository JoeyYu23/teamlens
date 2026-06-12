import { useEffect, useRef } from "react";

export function useLive(onMessage: (msg: { type: string; sessionId?: string }) => void) {
  const cb = useRef(onMessage);
  useEffect(() => { cb.current = onMessage; });
  useEffect(() => {
    let ws: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop = false;
    const connect = () => {
      if (stop) return;
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${location.host}/ws`);
      ws.onmessage = (e) => cb.current(JSON.parse(e.data));
      ws.onclose = () => { if (!stop) timer = setTimeout(connect, 3000); };
    };
    connect();
    return () => { stop = true; clearTimeout(timer); ws?.close(); };
  }, []);
}
