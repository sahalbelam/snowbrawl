import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BODY_Y, DT, EYE_Y, HEAD_Y, SPRINT_SPEED, TICK_RATE } from "../game/shared/constants";
import { decodeSnapshot, encodeCmds } from "../game/shared/protocol";
import { Btn, Kind, PropKind, type Cmd, type GameEvent, type Mode, type ServerMsg, type Snapshot, type V3 } from "../game/shared/types";
import type { MapId } from "../game/shared/map";
import { MAP_IDS } from "../game/shared/maps";
import { initPhysics } from "../game/shared/world";
import type { Client, PlayerChar } from "../game/server/entities";
import { startServer, type GameServer } from "../game/server/index";
import { Room } from "../game/server/room";
import { lob, waveKinds } from "../game/server/zombies";

beforeAll(initPhysics);

/** Client without a network: feeds commands straight into a room and records what it is sent. */
class Fake implements Client {
  name: string; color = "#ffffff"; ping = 0; seq = 0; snap: Snapshot | null = null;
  events: GameEvent[] = []; msgs: ServerMsg[] = [];
  constructor(readonly id: number) { this.name = "Bot" + id; }
  send(m: ServerMsg) { this.sendText(JSON.stringify(m)); }
  sendText(s: string) { const m = JSON.parse(s) as ServerMsg; if (m.t === "ev") this.events.push(...m.e); else if (m.t !== "roster") this.msgs.push(m); }
  sendSnap(b: Uint8Array) { this.snap = decodeSnapshot(b.slice().buffer as ArrayBuffer); }
  cmd(c: Partial<Cmd> = {}): Cmd { return { seq: ++this.seq, buttons: 0, slot: 0, yaw: 0, pitch: 0, viewTick: this.snap?.tick ?? 0, ...c }; }
  got<K extends GameEvent["k"]>(k: K) { return this.events.filter((e) => e.k === k) as Extract<GameEvent, { k: K }>[]; }
}
const setup = (mode: Mode, n: number, map: MapId = "frost") => {
  const room = new Room("t", "test", mode, map), bots = Array.from({ length: n }, (_, i) => new Fake(i + 1));
  for (const b of bots) room.join(b);
  return { room, bots };
};
const me = (r: Room, b: Fake) => r.members.get(b.id)!.char as PlayerChar;
const place = (r: Room, b: Fake, p: V3) => { const c = me(r, b); Object.assign(c.s, p, { vx: 0, vy: 0, vz: 0, protect: 0 }); return c; };
const aimAt = (from: V3, to: V3) => {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  return { yaw: Math.fround(Math.atan2(-dx, -dz)), pitch: Math.fround(Math.atan2(dy, Math.hypot(dx, dz))) };
};
const run = (r: Room, bots: Fake[], ticks: number, f?: (b: Fake, i: number) => Partial<Cmd>) => {
  for (let i = 0; i < ticks; i++) { for (const b of bots) r.cmds(b.id, [b.cmd(f?.(b, i))]); r.step(); }
};

describe("players", () => {
  test("a bot walks, and every command is acknowledged", () => {
    const { room, bots: [a] } = setup("ffa", 1);
    place(room, a, { x: 0, y: 0.05, z: 17 });
    run(room, [a], 10);
    const x0 = me(room, a).s.x;
    run(room, [a], TICK_RATE, () => ({ buttons: Btn.Right }));
    expect(me(room, a).s.x - x0).toBeGreaterThan(5.5);
    expect(me(room, a).s.x - x0).toBeLessThan(6.6);
    expect(a.snap!.ack).toBe(a.seq);
    expect(a.snap!.self!.x).toBe(me(room, a).s.x);
  });

  test("flooding commands does not make anyone faster", () => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    place(room, a, { x: -4, y: 0.05, z: 18 }); place(room, b, { x: -4, y: 0.05, z: -18 });
    run(room, [a, b], 10);
    const ax = me(room, a).s.x, bx = me(room, b).s.x, still = Btn.Right;
    for (let i = 0; i < 180; i++) {
      room.cmds(a.id, Array.from({ length: 10 }, () => a.cmd({ buttons: still }))); // ten times too many
      room.cmds(b.id, [b.cmd({ buttons: still })]);
      room.step();
    }
    const da = me(room, a).s.x - ax, db = me(room, b).s.x - bx;
    expect(da).toBeGreaterThan(5);
    expect(da - db).toBeLessThan(SPRINT_SPEED * 14 * DT + 0.2); // at most the credit buffer
  });

  test("a silent client still falls", () => {
    const { room, bots: [a] } = setup("ffa", 1);
    place(room, a, { x: 10, y: 5, z: 20 });
    for (let i = 0; i < 240; i++) room.step();
    expect(me(room, a).s.y).toBeLessThan(0.1);
  });
});

describe("combat", () => {
  /** Target strafes; the shooter aims at where it was `lag` ticks ago, which is what an interpolating client shows. */
  const duel = (lag: number, honest: boolean) => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    const A = place(room, a, { x: -3, y: 0.05, z: 17 });
    place(room, b, { x: 3, y: 0.05, z: 17 });
    A.s.weapon = 2;
    const trail = new Map<number, V3>();
    let hit = 0;
    // Shooter at x=-3 looks along +x; the target runs along z, across the line of fire.
    for (let i = 0; i < 100; i++) {
      const seen = room.tick - lag, p = trail.get(seen);
      const fire = i === 80 && p;
      const aim = p ? aimAt({ x: A.s.x, y: A.s.y + EYE_Y, z: A.s.z }, { x: p.x, y: p.y + BODY_Y, z: p.z }) : { yaw: 0, pitch: 0 };
      room.cmds(a.id, [a.cmd({ ...aim, buttons: Btn.Aim | (fire ? Btn.Fire : 0), viewTick: honest ? seen : room.tick })]);
      room.cmds(b.id, [b.cmd({ buttons: i < 40 ? Btn.Fwd | Btn.Sprint : Btn.Back | Btn.Sprint })]);
      room.step();
      const t = me(room, b);
      if (t) trail.set(room.tick, { x: t.s.x, y: t.s.y, z: t.s.z });
      hit = a.got("hit").length;
    }
    return { hit, a, b };
  };
  test("a shot hits where the shooter saw the moving target (lag compensation)", () => {
    const r = duel(24, true);
    expect(r.hit).toBe(1);
    expect(r.a.got("hit")[0].dmg).toBeGreaterThan(80);
    expect(r.b.got("hurt").length).toBe(1);
    expect(r.b.got("hit").length).toBe(0);
    expect(r.a.got("shot").length).toBe(0); // the shooter predicts its own shot
    expect(r.b.got("shot").length).toBe(1);
  });
  test("the same aim without the view time misses", () => expect(duel(24, false).hit).toBe(0));

  test("headshot kills, the score counts, the victim respawns", () => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    const A = place(room, a, { x: -5, y: 0.05, z: 17 }); place(room, b, { x: 5, y: 0.05, z: 17 });
    A.s.weapon = 2;
    run(room, [a, b], 30);
    const B = me(room, b);
    const aim = aimAt({ x: A.s.x, y: A.s.y + EYE_Y, z: A.s.z }, { x: B.s.x, y: B.s.y + HEAD_Y, z: B.s.z });
    run(room, [a, b], 20, (x, i) => (x === a ? { ...aim, buttons: Btn.Aim | (i === 0 ? Btn.Fire : 0) } : {}));
    const h = a.got("hit")[0];
    expect(h).toMatchObject({ id: b.id, head: true, kill: true });
    expect(b.got("death")[0]).toMatchObject({ id: b.id, by: a.id, w: 2, head: true });
    expect(room.members.get(a.id)!.kills).toBe(1);
    expect(me(room, b)).toBeNull();
    expect(b.snap!.self).toBeNull();
    run(room, [a, b], TICK_RATE * 3 + 5);
    expect(me(room, b)).not.toBeNull();
    expect(b.snap!.self!.protect).toBeGreaterThan(1);
  });

  test("walls stop bullets", () => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    const A = place(room, a, { x: 17, y: 0.05, z: 0 }); place(room, b, { x: 24, y: 0.05, z: 0 }); // ice wall at x=20
    A.s.weapon = 2;
    run(room, [a, b], 30);
    run(room, [a, b], 30, (x, i) => (x === a ? { yaw: Math.fround(-Math.PI / 2), pitch: 0, buttons: Btn.Aim | (i === 0 ? Btn.Fire : 0) } : {}));
    expect(b.got("shot").length).toBe(1);
    expect(a.got("hit").length).toBe(0);
  });

  test("grenade: flies, explodes after its fuse, throws players and crates", () => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    place(room, a, { x: 0, y: 0.05, z: 17 }); place(room, b, { x: 12, y: 0.05, z: 17 });
    run(room, [a, b], 20);
    const before = new Map(a.snap!.props.map((p) => [p.id, p]));
    let seen = false, top = 0;
    run(room, [a, b], TICK_RATE * 2 + 60, (x, i) => {
      seen ||= !!x.snap!.props.find((p) => p.kind === PropKind.Grenade);
      top = Math.max(top, me(room, b)?.s.y ?? 0);
      return x === a ? { yaw: Math.fround(-Math.PI / 2), pitch: Math.fround(0.0), buttons: i === 0 ? Btn.Grenade : 0 } : {};
    });
    expect(seen).toBe(true);
    expect(a.got("boom").length).toBeGreaterThanOrEqual(1);
    expect(a.snap!.props.some((p) => p.kind === PropKind.Grenade)).toBe(false);
    expect(a.snap!.self?.grenades).toBe(1);
    const moved = a.snap!.props.some((p) => { const q = before.get(p.id); return q && Math.hypot(p.x - q.x, p.z - q.z) > 0.3; });
    expect(moved || b.got("hurt").length > 0).toBe(true);
    expect(before.size).toBeGreaterThan(20);
  });

  test("a shot barrel explodes, hurts and comes back", () => {
    const { room, bots: [a, b] } = setup("ffa", 2);
    const A = place(room, a, { x: 5, y: 0.05, z: 11.5 });
    place(room, b, { x: 14.8, y: 0.05, z: 11.5 }); // next to the barrel at (13, 11.5)
    A.s.weapon = 2;
    run(room, [a, b], 20);
    const n = a.snap!.props.length;
    const aim = aimAt({ x: A.s.x, y: A.s.y + EYE_Y, z: A.s.z }, { x: 13, y: 0.5, z: 11.5 });
    run(room, [a, b], 60, (x, i) => (x === a ? { ...aim, buttons: Btn.Aim | (i === 0 ? Btn.Fire : 0) } : {}));
    expect(a.got("boom").length).toBe(1);
    expect(b.got("death").length + b.got("hurt").length).toBeGreaterThan(0);
    expect(a.snap!.props.length).toBe(n - 1);
    run(room, [a, b], TICK_RATE * 21);
    expect(a.snap!.props.length).toBe(n);
  });
});

describe("spawning", () => {
  for (const map of MAP_IDS) test(`${map}: respawns are safe but not at the far end`, () => {
    const { room, bots } = setup("ffa", 4, map), [a] = bots, seen = new Set<string>();
    let far = 0;
    for (let i = 0; i < 60; i++) {
      room.remove(me(room, a));
      (room as unknown as { spawn(m: unknown): void }).spawn(room.members.get(a.id));
      const p = me(room, a).s, d = Math.min(...bots.slice(1).map((b) => { const q = me(room, b).s; return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z); }));
      expect(d).toBeGreaterThan(22);
      far += d / 60; seen.add(`${p.x},${p.z}`);
    }
    console.log(`  ${map}: nearest enemy ${far.toFixed(0)} m away on average, ${seen.size} places used`);
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  // A whole wave against a player who stands still, for a few very different places.
  for (const map of MAP_IDS) test(`${map}: every zombie of a wave finds an idle player in time`, () => {
    const { room, bots: [a] } = setup("zombies", 1, map), spots = [room.map.teamSpawns[0], ...[0, 0.4, 0.8].map((f) => room.map.playerSpawns[Math.floor(f * room.map.playerSpawns.length)])];
    const secs: number[] = [], dist: number[] = [], late: string[] = [];
    (room.horde! as unknown as { rules(): void }).rules = () => {};
    for (const { pos } of spots) {
      for (const c of [...room.chars.values()]) if (c.kind) room.remove(c);
      room.game.phase = "playing"; room.game.wave = 1;
      const born = new Map<number, number>(), hold = () => { const c = me(room, a); c.hp = c.s.hp = 100; Object.assign(c.s, { x: pos.x, z: pos.z, vx: 0, vz: 0, protect: 9 }); };
      Object.assign(me(room, a).s, pos); hold();
      for (let i = 0; i < 120 * 75 && (i < 1300 || born.size); i++) {
        if (i % 100 === 0 && i < 1200) {
          const z = room.horde!.spawnZombie(([Kind.Walker, Kind.Runner, Kind.Brute] as Kind[])[(i / 100) % 3]);
          if (z) { born.set(z.id, i); dist.push(Math.hypot(z.s.x - pos.x, z.s.z - pos.z)); }
        }
        hold(); room.cmds(a.id, [a.cmd()]); a.events.length = 0; room.step();
        for (const [id, at] of born) {
          const z = room.chars.get(id);
          if (!z) { born.delete(id); late.push("relocated"); } // the safety net had to help
          else if (Math.hypot(z.s.x - pos.x, z.s.z - pos.z) < 3.6 && Math.abs(z.s.y - pos.y) < 2) { secs.push((i - at) * DT); born.delete(id); room.remove(z); }
        }
      }
      for (const id of born.keys()) { const s = room.chars.get(id)!.s; late.push(`kind ${room.chars.get(id)!.kind} at ${s.x.toFixed(1)},${s.y.toFixed(1)},${s.z.toFixed(1)} for ${pos.x},${pos.y},${pos.z}`); }
    }
    secs.sort((x, y) => x - y); dist.sort((x, y) => x - y);
    console.log(`  ${map}: ${secs.length} arrived, median ${secs[secs.length >> 1]?.toFixed(1)} s, last ${secs.at(-1)?.toFixed(1)} s; appeared ${dist[0].toFixed(0)}-${dist.at(-1)!.toFixed(0)} m away`, late);
    expect(dist[0]).toBeGreaterThan(11);
    expect(dist.filter((d) => d >= 15 && d <= 45).length / dist.length).toBeGreaterThan(0.7);
    expect(late.length).toBe(0);
  }, 60000);
});

describe("zombies", () => {
  const spots = { tower: { x: 3.4, y: 3.55, z: -2 }, roof: { x: -3, y: 3.65, z: 25 }, ledge: { x: 29.5, y: 2.25, z: 1 }, ground: { x: -14, y: 0.05, z: 20 } };
  for (const [name, p] of Object.entries(spots)) test(`reach and hit a player on the ${name}`, () => {
    const { room, bots: [a] } = setup("zombies", 1);
    room.game.phase = "playing"; room.game.wave = 1;
    place(room, a, p);
    const h = room.horde! as unknown as { rules(): void };
    h.rules = () => {};
    const kinds = [Kind.Walker, Kind.Runner, Kind.Brute];
    const from = [{ x: -34, y: 0, z: -34 }, { x: 34, y: 0, z: 34 }, { x: 0, y: 0, z: -33 }];
    const attackers = new Set<number>();
    kinds.forEach((k, i) => room.horde!.spawnZombie(k, from[i]));
    const zs = [...room.chars.values()].filter((c) => c.kind);
    let t = 0;
    for (; t < TICK_RATE * 60 && attackers.size < 3; t++) {
      const c = me(room, a);
      c.hp = c.s.hp = 100; Object.assign(c.s, p, { vx: 0, vy: 0, vz: 0, protect: 0 }); // immovable target
      a.events.length = 0;
      room.cmds(a.id, [a.cmd()]); room.step();
      if (a.got("hurt").length) for (const z of zs) if (Math.hypot(z.s.x - p.x, z.s.y - p.y, z.s.z - p.z) < 3.2) attackers.add(z.kind);
    }
    console.log(`  ${name}: all three attacked after ${(t * DT).toFixed(1)} s`, [...attackers]);
    expect(attackers.size).toBe(3);
  }, 60000);

  test("waves progress, everyone dead ends the match, it restarts", () => {
    const { room, bots: [a, b] } = setup("zombies", 2);
    expect(room.game.phase).toBe("break");
    run(room, [a, b], TICK_RATE * 10 + 2);
    expect(room.game).toMatchObject({ phase: "playing", wave: 1 });
    expect(a.got("wave")[0]).toMatchObject({ n: 1, count: 11 });
    const slay = () => { for (const c of [...room.chars.values()]) if (c.kind) room.damage(c, 1e6, { by: a.id, w: 0, head: false, p: c.s, from: c.s, imp: { x: 0, y: 0, z: 0 } }); };
    const kill = (x: Fake) => { const c = me(room, x); c.s.protect = 0; room.damage(c, 1e6, { by: 1500, w: -3, head: false, p: c.s, from: c.s, imp: { x: 0, y: 0, z: 0 } }); };
    kill(b);
    expect(me(room, b)).toBeNull();
    room.leave(b.id); room.join(b); // rejoining is no way back in
    expect(me(room, b)).toBeNull();
    for (let i = 0; i < TICK_RATE * 40 && room.game.phase === "playing"; i++) { me(room, a).hp = me(room, a).s.hp = 100; run(room, [a, b], 1); slay(); }
    expect(a.got("waveClear").length).toBe(1);
    expect(room.members.get(a.id)!.kills).toBe(11);
    expect(me(room, b)).not.toBeNull();
    run(room, [a, b], TICK_RATE * 10 + 2);
    expect(room.game.wave).toBe(2);
    kill(a); kill(b);
    run(room, [a, b], 2);
    expect(room.game).toMatchObject({ phase: "over", bestWave: 2 });
    run(room, [a, b], TICK_RATE * 12 + 2);
    expect(room.game).toMatchObject({ phase: "break", wave: 0 });
    expect(me(room, a)).not.toBeNull();
  }, 30000);

  test("no friendly fire, and throwers hit", () => {
    const { room, bots: [a, b] } = setup("zombies", 2);
    const A = place(room, a, { x: -5, y: 0.05, z: 17 }); place(room, b, { x: 5, y: 0.05, z: 17 });
    A.s.weapon = 2;
    run(room, [a, b], 20, (x, i) => (x === a ? { yaw: Math.fround(-Math.PI / 2), pitch: -0.05, buttons: i === 5 ? Btn.Fire | Btn.Aim : Btn.Aim } : {}));
    expect(b.got("hurt").length).toBe(0);
    (room.horde! as unknown as { rules(): void }).rules = () => {};
    room.horde!.spawnZombie(Kind.Thrower, { x: 14, y: 0, z: 20 });
    place(room, a, { x: 0, y: 0.05, z: 17 }); place(room, b, { x: 0, y: 0.05, z: -17 });
    run(room, [a, b], TICK_RATE * 9);
    expect(a.got("splat").length).toBeGreaterThan(1);
    expect(a.got("hurt").length).toBeGreaterThan(0);
  });

  test("wave composition and the throwing arc", () => {
    expect(waveKinds(1, 1).every((k) => k === Kind.Walker)).toBe(true);
    expect(waveKinds(5, 4).filter((k) => k === Kind.Brute).length).toBe(4);
    expect(waveKinds(60, 16).length).toBe(160);
    const v = lob({ x: 0, y: 2, z: 0 }, { x: 12, y: 1, z: 5 }, 19)!, t = 12 / v.x;
    expect(2 + v.y * t - 7.5 * t * t).toBeCloseTo(1, 4);
    expect(lob({ x: 0, y: 0, z: 0 }, { x: 90, y: 0, z: 0 }, 19)).toBeNull();
  });
});

describe("network", () => {
  let srv: GameServer;
  beforeAll(async () => { srv = await startServer({ port: 0, staticDir: "/nonexistent-snowbrawl", hostname: "127.0.0.1" }); });
  afterAll(() => srv.stop());

  const connect = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${srv.port}/ws`);
    ws.binaryType = "arraybuffer";
    const msgs: ServerMsg[] = [], snaps: Snapshot[] = [];
    ws.onmessage = (e) => { if (typeof e.data === "string") msgs.push(JSON.parse(e.data)); else snaps.push(decodeSnapshot(e.data)!); };
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    const wait = async (f: () => unknown, ms = 3000) => { const end = performance.now() + ms; while (!f()) { if (performance.now() > end) throw new Error("timeout: " + f); await Bun.sleep(5); } };
    const last = <T extends ServerMsg["t"]>(t: T) => msgs.filter((m) => m.t === t).at(-1) as Extract<ServerMsg, { t: T }> | undefined;
    return { ws, msgs, snaps, wait, last, send: (m: unknown) => ws.send(JSON.stringify(m)) };
  };

  test("full session over real websockets; garbage does no harm", async () => {
    const a = await connect(), b = await connect();
    await a.wait(() => a.last("welcome") && a.last("rooms"));
    a.send({ t: "hello", name: "  Al\u0000ice with a very long name  ", color: "red" });
    a.send({ t: "create", name: "Arena", mode: "ffa" });
    await a.wait(() => a.last("joined"));
    await b.wait(() => b.last("rooms")?.rooms.length === 1);
    b.send({ t: "join", id: b.last("rooms")!.rooms[0].id });
    await b.wait(() => b.last("joined"));
    expect(b.last("joined")!.roster[0].name).toBe("Alice with a ver");
    expect(b.last("joined")!.roster[0].color).toMatch(/^#/);

    // garbage of every kind
    for (const s of ["{", "null", "[]", "{}", '{"t":"join"}', '{"t":"create","mode":"x"}', '{"t":"chat","text":{}}', '{"t":"ping","c":"x"}', '{"t":"hello","name":5,"color":{}}']) b.ws.send(s);
    b.ws.send(new Uint8Array([])); b.ws.send(new Uint8Array([1, 200])); b.ws.send(new Uint8Array([9, 9, 9])); b.ws.send(new Uint8Array(500).fill(255));
    b.ws.send(encodeCmds([{ seq: 1, buttons: 65535, slot: 255, yaw: NaN, pitch: 0, viewTick: 0 }]));
    b.ws.send(encodeCmds([{ seq: 1, buttons: 65535, slot: 255, yaw: 1e30, pitch: 99, viewTick: -1e300 }]));

    await a.wait(() => a.snaps.length > 5);
    const you = a.last("joined")!.you;
    let seq = 0;
    const iv = setInterval(() => a.ws.send(encodeCmds([0, 1].map(() => ({ seq: ++seq, buttons: Btn.Fwd, slot: 0, yaw: 0, pitch: 0, viewTick: a.snaps.at(-1)!.tick })))), (2 * 1000) / TICK_RATE);
    const p0 = a.snaps.at(-1)!.self!, t0 = a.snaps.at(-1)!.tick, w0 = performance.now(), n0 = a.snaps.length;
    await Bun.sleep(1500);
    clearInterval(iv);
    const s = a.snaps.at(-1)!, secs = (performance.now() - w0) / 1000, rate = (s.tick - t0) / secs;
    console.log(`  server ran at ${rate.toFixed(1)} ticks/s, ${((a.snaps.length - n0) / secs).toFixed(1)} snapshots/s, ack lag ${seq - s.ack}`);
    expect(rate).toBeGreaterThan(TICK_RATE * 0.93); expect(rate).toBeLessThan(TICK_RATE * 1.07);
    expect(Math.hypot(s.self!.x - p0.x, s.self!.z - p0.z)).toBeGreaterThan(1);
    expect(s.chars.find((c) => c.id === you)!.x).toBeCloseTo(s.self!.x, 3);

    a.send({ t: "ping", c: 42, rtt: 7 });
    await a.wait(() => a.last("pong")?.c === 42);
    for (let i = 0; i < 20; i++) b.send({ t: "chat", text: "spam " + i });
    await a.wait(() => a.last("chat"));
    await Bun.sleep(100);
    expect(a.msgs.filter((m) => m.t === "chat").length).toBeLessThanOrEqual(5);

    b.send({ t: "leave" });
    await b.wait(() => b.last("left"));
    a.ws.close(); 
    await b.wait(() => b.last("rooms")!.rooms.length === 0);
    expect(srv.rooms.size).toBe(0);
    b.ws.close();
  }, 15000);

  test("matches run on the chosen map; an unknown map becomes frost", async () => {
    const list: [unknown, MapId][] = [...MAP_IDS.map((m) => [m, m] as [unknown, MapId]), ["moon", "frost"], [undefined, "frost"], [{}, "frost"], ["toString", "frost"]];
    const lobby = await connect(); // room lists go to those who are not in a match
    for (const [map, want] of list) {
      const c = await connect();
      await c.wait(() => c.last("welcome"));
      c.send({ t: "create", name: "M", mode: "ffa", map });
      await c.wait(() => c.last("joined") && c.snaps.length > 2);
      expect(c.last("joined")!.room.map).toBe(want);
      await lobby.wait(() => lobby.last("rooms")?.rooms.some((r) => r.map === want));
      c.ws.close();
      const end = performance.now() + 2000;
      while (srv.rooms.size && performance.now() < end) await Bun.sleep(5);
      expect(srv.rooms.size).toBe(0);
    }
    lobby.ws.close();
  }, 15000);

  test("http: helpful message without a build, no path traversal", async () => {
    const base = `http://127.0.0.1:${srv.port}`;
    expect((await fetch(base + "/")).status).toBe(503);
    const s = await startServer({ port: 0, staticDir: import.meta.dir + "/fixtures-none/..", hostname: "127.0.0.1" });
    await Bun.write(import.meta.dir + "/index.html", "<p>hi</p>");
    try {
      const b2 = `http://127.0.0.1:${s.port}`;
      const r = await fetch(b2 + "/");
      expect(r.status).toBe(200); expect(r.headers.get("content-type")).toContain("text/html");
      for (const p of ["/..%2fpackage.json", "/%2e%2e/package.json", "/..%2f..%2f..%2f..%2fetc/passwd", "/%00", "/%zz"]) expect((await fetch(b2 + p)).status).toBe(404);
    } finally { s.stop(); await Bun.file(import.meta.dir + "/index.html").delete(); }
  });
});

for (const map of MAP_IDS) test(`benchmark on ${map}: 8 players, 36 zombies, all props`, () => {
  const { room, bots } = setup("zombies", 8, map);
  room.game.phase = "playing"; room.game.wave = 8;
  (room.horde! as unknown as { rules(): void }).rules = () => {};
  const refill = () => {
    for (let i = [...room.chars.values()].filter((c) => c.kind).length; i < 36; i++) {
      room.horde!.spawnZombie(([1, 1, 2, 2, 3, 4] as Kind[])[i % 6]);
    }
  };
  const times: number[] = [];
  for (let i = 0; i < TICK_RATE * 15; i++) {
    if (i % 60 === 0) refill();
    for (const b of bots) {
      const c = me(room, b);
      if (c) c.hp = c.s.hp = 100;
      room.cmds(b.id, [b.cmd({ buttons: (i >> 6) % 2 ? Btn.Fwd | Btn.Fire : Btn.Left | Btn.Jump | Btn.Fire, yaw: Math.fround(i * 0.01 + b.id), pitch: -0.1 })]);
    }
    const t = performance.now();
    room.step();
    if (i > 120) times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  const avg = times.reduce((a, b) => a + b, 0) / times.length, q = (p: number) => times[Math.floor(times.length * p)].toFixed(2);
  console.log(`  ${map} tick: avg ${avg.toFixed(2)} ms, median ${q(0.5)}, p99 ${q(0.99)}, max ${q(0.9999)} (budget ${(1000 / TICK_RATE).toFixed(2)})`);
  expect(avg).toBeLessThan(6);
}, 60000);

describe("no safe place to camp", () => {
  const spots: [MapId, string, V3][] = [
    ["frost", "ice pillar", { x: 17, y: 3.05, z: 15 }], ["frost", "wall", { x: 24, y: 2.85, z: 23 }], ["jungle", "standing stone", { x: 12, y: 4.75, z: -12 }],
    ["jungle", "tree-house roof", { x: 41, y: 7.7, z: -17 }], ["city", "van roof", { x: 9, y: 2.42, z: 10 }], ["city", "monument", { x: 0, y: 7.15, z: 0 }], ["city", "container", { x: 41, y: 2.65, z: -35 }],
  ];
  for (const [map, what, p] of spots) test(`${map}: ${what}`, () => {
    const room = new Room("t", "test", "zombies", map), a = new Fake(1);
    room.join(a); run(room, [a], 5);
    room.game.phase = "playing"; room.game.wave = 1; room.game.endsAt = 0;
    place(room, a, p); run(room, [a], 60);
    const s = me(room, a).s, y = s.y;
    for (let i = 0, n = 0; n < 4 && i < 60; i++) if (room.horde!.spawnZombie(Kind.Walker)) n++;
    let t = 0;
    for (; t < TICK_RATE * 60 && !a.got("hurt").length; t++) run(room, [a], 1);
    console.log(`  ${map} ${what} (stood at ${y.toFixed(2)}): first hit after ${(t / TICK_RATE).toFixed(1)} s`);
    expect(a.got("hurt").length).toBeGreaterThan(0);
    room.dispose();
  });
  test("zombies that can walk to a player do not throw", () => {
    const { room, bots: [a] } = setup("zombies", 1);
    run(room, [a], 5); room.game.phase = "playing"; room.game.wave = 1; room.game.endsAt = 0;
    for (let i = 0, n = 0; n < 5 && i < 60; i++) if (room.horde!.spawnZombie(Kind.Walker)) n++;
    let balls = 0;
    for (let i = 0; i < TICK_RATE * 40; i++) { const c = me(room, a); c.hp = c.s.hp = 100; run(room, [a], 1); balls += a.snap!.props.filter((q) => q.kind === PropKind.Snowball).length; }
    expect(a.got("hurt").length).toBeGreaterThan(3); expect(balls).toBe(0);
    room.dispose();
  });
});
