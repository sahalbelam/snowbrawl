// Websocket client: JSON text for messages, binary for inputs and snapshots. Reconnects on its own.
import { DEV_GAME_PORT, WS_PATH } from "../shared/constants";
import { MAX_CMDS_PER_MSG, decodeSnapshot, encodeCmds } from "../shared/protocol";
import type { ClientMsg, Cmd, ServerMsg, Snapshot } from "../shared/types";

export interface NetHandlers {
  open(): void;
  close(): void;
  message(m: ServerMsg): void;
  snapshot(s: Snapshot, now: number): void;
}
export function serverUrl(): string {
  const { protocol, hostname, host } = window.location;
  return (protocol === "https:" ? "wss://" : "ws://") + (process.env.NODE_ENV === "development" ? `${hostname}:${DEV_GAME_PORT}` : host) + WS_PATH;
}

export class Net {
  rtt = 0; // ms, smoothed
  private ws: WebSocket | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private pinger: ReturnType<typeof setInterval> | undefined;
  private tries = 0;
  private closed = false;
  constructor(private readonly h: NetHandlers, private readonly url = serverUrl()) {}

  get open() { return this.ws?.readyState === WebSocket.OPEN; }

  connect() {
    if (this.closed) return;
    const ws = (this.ws = new WebSocket(this.url));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      this.tries = 0;
      this.h.open();
      this.ping();
      this.pinger = setInterval(() => this.ping(), 1000);
    };
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (ws !== this.ws) return;
      const now = performance.now();
      if (typeof e.data === "string") {
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.t === "pong") { const r = now - m.c; this.rtt = this.rtt ? this.rtt * 0.7 + r * 0.3 : r; }
        else this.h.message(m);
      } else {
        const s = decodeSnapshot(e.data);
        if (s) this.h.snapshot(s, now);
      }
    };
    ws.onclose = () => {
      if (ws !== this.ws) return;
      clearInterval(this.pinger);
      this.ws = null;
      if (this.closed) return;
      this.h.close();
      this.retry = setTimeout(() => this.connect(), Math.min(3000, 400 * 1.6 ** this.tries++));
    };
  }
  private ping() { this.send({ t: "ping", c: performance.now(), rtt: Math.round(this.rtt) }); }
  send(m: ClientMsg) { if (this.open) this.ws!.send(JSON.stringify(m)); }
  sendCmds(cmds: Cmd[]) {
    if (!this.open) return;
    for (let i = 0; i < cmds.length; i += MAX_CMDS_PER_MSG) this.ws!.send(encodeCmds(cmds.slice(i, i + MAX_CMDS_PER_MSG)));
  }
  dispose() {
    this.closed = true;
    clearTimeout(this.retry); clearInterval(this.pinger);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}
