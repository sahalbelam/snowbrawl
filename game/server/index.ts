// The whole backend: static files, websocket, rooms and the simulation loop in one Bun process.
import { existsSync, statSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join, normalize, resolve, sep } from "node:path";
import type { ServerWebSocket } from "bun";
import { DEV_GAME_PORT, MAX_PLAYERS, PLAYER_COLORS, PORT, TICK_RATE, WS_PATH } from "../shared/constants";
import { decodeCmds } from "../shared/protocol";
import type { ClientMsg, RoomInfo, ServerMsg } from "../shared/types";
import { initPhysics } from "../shared/world";
import type { Client } from "./entities";
import { getNav } from "./nav";
import type { MapId } from "../shared/map";
import { MAPS, MAP_IDS, isMapId } from "../shared/maps";
import { Room } from "./room";

const STEP_MS = 1000 / TICK_RATE;
const MAX_ROOMS = 12, MAX_CLIENTS = 200;
const SNAP_BACKLOG = 128 * 1024; // skip snapshots for a socket that is this far behind
const DEAD_BACKLOG = 8 * 1024 * 1024; // give up on it entirely

class Conn implements Client {
  name = ""; color = PLAYER_COLORS[0]; ping = 0;
  room: Room | null = null;
  chatTokens = 5; chatAt = 0;
  constructor(readonly id: number, private readonly ws: ServerWebSocket<Data>) {}
  send(m: ServerMsg) { this.sendText(JSON.stringify(m)); }
  sendText(s: string) { if (this.ws.readyState === 1) this.ws.sendText(s); }
  sendSnap(b: Uint8Array) {
    if (this.ws.readyState !== 1) return;
    const lag = this.ws.getBufferedAmount();
    if (lag > DEAD_BACKLOG) this.ws.terminate();
    else if (lag <= SNAP_BACKLOG) this.ws.sendBinary(b);
  }
}
interface Data { conn: Conn | null }

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "").trim().slice(0, max) : "");

export function lanUrls(port: number): string[] {
  const out: string[] = [];
  for (const [name, list] of Object.entries(networkInterfaces())) {
    if (/^(docker|br-|veth|virbr)/.test(name)) continue;
    for (const a of list ?? []) if (a.family === "IPv4" && !a.internal) out.push(`http://${a.address}:${port}`);
  }
  return out;
}

export interface GameServer { port: number; rooms: Map<string, Room>; stop(): void }

export async function startServer(opts: { port: number; staticDir: string; dev?: boolean; hostname?: string }): Promise<GameServer> {
  await initPhysics();
  for (const id of MAP_IDS) getNav(MAPS[id]); // about half a second each, before anyone can connect

  const conns = new Map<number, Conn>(), rooms = new Map<string, Room>();
  let nextId = 1, nextRoom = 1, listDirty = false;
  let lan: string[] = [];

  // ---- rooms
  const list = (): RoomInfo[] => [...rooms.values()].map((r) => r.info());
  const pushRooms = () => { const s = JSON.stringify({ t: "rooms", rooms: list() } satisfies ServerMsg); for (const c of conns.values()) if (!c.room) c.sendText(s); };
  const leave = (c: Conn) => {
    const r = c.room;
    if (!r) return;
    c.room = null;
    r.leave(c.id);
    if (!r.members.size) { rooms.delete(r.id); clocks.delete(r); r.dispose(); }
    listDirty = true;
  };
  const enter = (c: Conn, r: Room) => { leave(c); c.room = r; r.join(c); };

  // ---- fixed-step loop: real time is turned into whole ticks; a stall is dropped, not replayed in fast forward
  const clocks = new Map<Room, number>(); // room -> time of its next tick
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const loop = () => {
    timer = null;
    if (stopped) return;
    let next = Infinity;
    for (const [room, due0] of clocks) {
      let due = due0, now = performance.now();
      if (now - due > 120) due = now - STEP_MS;
      while (due <= now && clocks.has(room)) {
        try { room.step(); } catch (e) {
          console.error(`Room "${room.name}" crashed and was closed:`, e);
          for (const m of [...room.members.values()]) {
            const c = conns.get(m.client.id);
            if (c) { c.room = null; c.send({ t: "left" }); c.send({ t: "error", msg: "The match crashed, please start a new one." }); }
          }
          rooms.delete(room.id); clocks.delete(room); listDirty = true;
          break;
        }
        due += STEP_MS;
        now = performance.now();
      }
      if (clocks.has(room)) { clocks.set(room, due); next = Math.min(next, due); }
    }
    if (listDirty) { listDirty = false; pushRooms(); }
    schedule(next);
  };
  const schedule = (at: number) => { if (at !== Infinity && !timer && !stopped) timer = setTimeout(loop, Math.max(0, Math.floor(at - performance.now()))); };
  const flushList = setInterval(() => { if (listDirty) { listDirty = false; pushRooms(); } }, 200);

  const createRoom = (name: string, mode: "ffa" | "zombies", map: MapId) => {
    const r = new Room(String(nextRoom++), name, mode, map, () => { listDirty = true; });
    rooms.set(r.id, r);
    clocks.set(r, performance.now() + STEP_MS);
    schedule(performance.now());
    return r;
  };

  // ---- messages
  const onText = (c: Conn, text: string) => {
    if (text.length > 4096) return;
    let m: ClientMsg;
    try { m = JSON.parse(text); } catch { return; }
    if (!m || typeof m !== "object") return;
    switch (m.t) {
      case "hello":
        c.name = clean(m.name, 16) || `Snowman ${c.id}`;
        c.color = typeof m.color === "string" && /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : PLAYER_COLORS[c.id % PLAYER_COLORS.length];
        break;
      case "create":
        if (rooms.size >= MAX_ROOMS) return c.send({ t: "error", msg: "Too many matches are running already." });
        if (m.mode !== "ffa" && m.mode !== "zombies") return;
        enter(c, createRoom(clean(m.name, 24) || `${c.name || "Snowman"}'s match`, m.mode, isMapId(m.map) ? m.map : "frost"));
        break;
      case "join": {
        const r = rooms.get(String(m.id));
        if (!r) return c.send({ t: "error", msg: "That match no longer exists." });
        if (r === c.room) return;
        if (r.full) return c.send({ t: "error", msg: `That match is full (${MAX_PLAYERS} players).` });
        enter(c, r);
        break;
      }
      case "leave":
        if (c.room) { leave(c); c.send({ t: "left" }); c.send({ t: "rooms", rooms: list() }); }
        break;
      case "chat": {
        const text = clean(m.text, 120), now = performance.now();
        c.chatTokens = Math.min(5, c.chatTokens + (now - c.chatAt) / 1000); c.chatAt = now;
        if (!text || !c.room || c.chatTokens < 1) return;
        c.chatTokens--;
        c.room.broadcast(JSON.stringify({ t: "chat", from: c.name, color: c.color, text } satisfies ServerMsg));
        break;
      }
      case "ping":
        if (!Number.isFinite(m.c)) return;
        if (Number.isFinite(m.rtt)) c.ping = Math.max(0, Math.min(999, Math.round(m.rtt)));
        c.send({ t: "pong", c: m.c, tick: c.room?.tick ?? 0 });
        break;
    }
  };

  // ---- http
  const root = resolve(opts.staticDir);
  const file = (path: string): string | null => {
    let p: string;
    try { p = normalize(decodeURIComponent(path)); } catch { return null; }
    const full = resolve(join(root, p));
    if (p.includes("\0") || (full !== root && !full.startsWith(root + sep))) return null;
    for (const f of [full, full + ".html", join(full, "index.html")]) if (existsSync(f) && statSync(f).isFile()) return f;
    return null;
  };

  const server = Bun.serve<Data>({
    port: opts.port, hostname: opts.hostname ?? "0.0.0.0",
    fetch(req, srv) {
      const url = new URL(req.url);
      if (url.pathname === WS_PATH) {
        if (conns.size >= MAX_CLIENTS) return new Response("Server full", { status: 503 });
        return srv.upgrade(req, { data: { conn: null } }) ? undefined : new Response("This address is for the game connection.", { status: 426 });
      }
      if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
      if (opts.dev) return new Response("Development game server. Open the page on port 3000.", { status: 404 });
      if (!existsSync(join(root, "index.html"))) return new Response(`The game page has not been built yet.\nRun "bun run build", then reload. (looked in ${root})`, { status: 503 });
      const f = file(url.pathname);
      if (!f) return new Response("Not found", { status: 404 });
      const hashed = url.pathname.startsWith("/_next/static/");
      return new Response(Bun.file(f), { headers: { "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache", "X-Content-Type-Options": "nosniff" } });
    },
    websocket: {
      perMessageDeflate: false, maxPayloadLength: 16 * 1024, idleTimeout: 60, backpressureLimit: 16 * 1024 * 1024, sendPings: true,
      open(ws) {
        while (conns.has(nextId) || nextId >= 1000) nextId = nextId >= 999 ? 1 : nextId + 1; // zombies start at 1000
        const c = new Conn(nextId, ws);
        nextId++;
        c.name = `Snowman ${c.id}`; c.color = PLAYER_COLORS[c.id % PLAYER_COLORS.length];
        ws.data.conn = c;
        conns.set(c.id, c);
        c.send({ t: "welcome", id: c.id, lan });
        c.send({ t: "rooms", rooms: list() });
      },
      message(ws, data) {
        const c = ws.data.conn;
        if (!c) return;
        if (typeof data === "string") return onText(c, data);
        const cmds = decodeCmds(data);
        if (cmds) c.room?.cmds(c.id, cmds);
      },
      close(ws) { const c = ws.data.conn; if (c) { leave(c); conns.delete(c.id); } },
    },
  });
  const port = server.port!;
  lan = lanUrls(opts.dev ? PORT : port);
  return { port, rooms, stop() { stopped = true; if (timer) clearTimeout(timer); clearInterval(flushList); server.stop(true); } };
}

if (import.meta.main) {
  const dev = process.env.SNOWBRAWL_DEV === "1";
  const port = Number(process.env.PORT) || (dev ? DEV_GAME_PORT : PORT);
  // Next to the bundled server in a release, in the project root otherwise.
  const staticDir = process.env.SNOWBRAWL_OUT ?? (existsSync(join(import.meta.dir, "out")) ? join(import.meta.dir, "out") : resolve(import.meta.dir, "../../out"));
  try {
    const s = await startServer({ port, staticDir, dev });
    if (dev) console.log(`Game server (dev) on port ${s.port}`);
    else {
      console.log(`\n  SNOWBRAWL is running.\n\n  On this PC:       http://localhost:${s.port}`);
      const urls = lanUrls(s.port);
      for (const u of urls) console.log(`  On the network:   ${u}`);
      if (!urls.length) console.log("  No network connection found: only this PC can play.");
      if (!existsSync(join(staticDir, "index.html"))) console.log(`\n  WARNING: the page is not built yet. Run "bun run build" first.`);
      console.log("\n  Press Ctrl+C to stop.\n");
    }
  } catch (e) {
    if ((e as { code?: string }).code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Close the other program, or pick another port:  PORT=3100 bun run start`);
      process.exit(1);
    }
    throw e;
  }
}
