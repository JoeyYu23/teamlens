import { useEffect, useRef } from "react";

export function useLive(onMessage: (msg: { type: string; sessionId?: string }) => void) {
  const cb = useRef(onMessage);
  cb.current = onMessage;
  useEffect(() => {
    let ws: WebSocket; let stop = false;
    const connect = () => {
      ws = new WebSocket(`ws://${location.host}/ws`);
      ws.onmessage = (e) => cb.current(JSON.parse(e.data));
      ws.onclose = () => { if (!stop) setTimeout(connect, 3000); };
    };
    connect();
    return () => { stop = true; ws.close(); };
  }, []);
}
