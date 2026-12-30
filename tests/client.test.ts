import { beforeAll, describe, expect, test } from "bun:test";
import { Input } from "../game/client/input";
import { Interpolator, lerpAngle, slerp } from "../game/client/interp";
import { Predictor } from "../game/client/prediction";
import { DT, TICK_RATE } from "../game/shared/constants";
import type { MoveEnv } from "../game/shared/movement";
import { newPlayerState, stepPlayer, type PlayerState } from "../game/shared/player";
import { decodeCmds, decodeSnapshot, encodeCmds, encodeShared, encodeSnapshot } from "../game/shared/protocol";
import { Btn, type Cmd, type Snapshot } from "../game/shared/types";
import { MAPS } from "../game/shared/maps";
import { rng } from "../game/shared/weapons";
import { SimWorld, initPhysics } from "../game/shared/world";

beforeAll(async () => { await initPhysics(); });

/** Real binary encoding both ways, a random delay on each hop, in order like TCP. */
class Pipe<T> {
  private q: { at: number; m: T }[] = [];
  constructor(private lat: number, private jitter: number, private r: () => number) {}
  send(m: T, now: number) { this.q.push({ at: Math.max(this.q.at(-1)?.at ?? 0, now + this.lat + this.r() * this.jitter), m }); }
  recv(now: number): T[] { const out: T[] = []; while (this.q.length && this.q[0].at <= now) out.push(this.q.shift()!.m); return out; }
}

interface Run { seconds: number; lat: number; jitter: number; fps: () => number; buttons: (t: number, r: () => number) => number; spawn?: [number, number, number]; server?: (tick: number, s: PlayerState) => void; frame?: (t: number, p: Predictor, server: PlayerState) => void }
function simulate(o: Run) {
  const r = rng(42), sim = new SimWorld(MAPS.frost), p = new Predictor();
  p.reset(7);
  const env: MoveEnv = { sim, selfId: 7, blockers: [], dyn: () => undefined };
  const s = newPlayerState();
  [s.x, s.y, s.z] = o.spawn ?? [14, 0.05, 20];
  const up = new Pipe<ArrayBuffer>(o.lat, o.jitter, r), down = new Pipe<Uint8Array>(o.lat, o.jitter, r);
  let tick = 0, ack = 0, now = 0, yaw = 2.5, shots = 0;
  const queue: Cmd[] = [];
  let nextFrame = 0;
  for (; now < o.seconds * 1000; now += 1) {
    while ((tick + 1) * DT * 1000 <= now) {
      tick++;
      for (const b of up.recv(now)) queue.push(...decodeCmds(new Uint8Array(b))!);
      for (let n = queue.length > 6 ? 2 : 1; n > 0 && queue.length; n--) { const c = queue.shift()!; stepPlayer(s, c, env); ack = c.seq; }
      o.server?.(tick, s);
      if (tick % 2 === 0) down.send(encodeSnapshot(tick, ack, s, encodeShared([], [])), now);
    }
    if (now < nextFrame) continue;
    const dt = o.fps();
    nextFrame = now + dt * 1000;
    for (const b of down.recv(now)) { const d = decodeSnapshot(b.buffer as ArrayBuffer)!; p.onServer(d.ack, d.self); }
    p.setWorld([], []);
    yaw += (r() - 0.5) * 0.3;
    const cmds = p.advance(dt, tick, () => ({ buttons: o.buttons(now / 1000, r), slot: r() < 0.002 ? 1 + Math.floor(r() * 4) : 0, yaw, pitch: 0.1 }), (res) => { if (res.shot) shots++; });
    if (cmds.length) up.send(encodeCmds(cmds), now);
    o.frame?.(now / 1000, p, s);
  }
  return { p, s, shots };
}
let held = 0;
const roam = (_t: number, r: () => number) => {
  if (r() < 0.03) held = (r() < 0.85 ? Btn.Fwd : Btn.Back) | (r() < 0.3 ? Btn.Left : r() < 0.4 ? Btn.Right : 0) | (r() < 0.4 ? Btn.Sprint : 0) | (r() < 0.3 ? Btn.Fire : 0) | (r() < 0.2 ? Btn.Aim : 0);
  return held | (r() < 0.02 ? Btn.Jump : 0) | (r() < 0.003 ? Btn.Reload : 0);
};

describe("prediction", () => {
  test("60 s of running, jumping and shooting across the arena needs no corrections, with latency and jitter", () => {
    const cells = new Set<string>();
    const { p, shots } = simulate({
      seconds: 60, lat: 15, jitter: 20, fps: () => 1 / 144 + Math.random() * 0.012, buttons: roam,
      frame: (_t, _p, s) => cells.add(Math.round(s.x / 3) + "," + Math.round(s.z / 3)),
    });
    expect(cells.size).toBeGreaterThan(25); // it really went places
    expect(shots).toBeGreaterThan(20);
    expect(p.corrections).toBe(0);
  }, 60000);

  test("converges after a knockback the client could not know about, without a camera jump", () => {
    let worst = 0, prev: { x: number; z: number } | null = null;
    const { p, s } = simulate({
      seconds: 4, lat: 10, jitter: 5, fps: () => 1 / 120, buttons: () => 0,
      server: (tick, st) => { if (tick === 240) { st.vx += 5; st.vy = 6; st.grounded = 0; } },
      frame: (_t, pr) => { if (!pr.state) return; const v = pr.viewPos(); if (prev) worst = Math.max(worst, Math.hypot(v.x - prev.x, v.z - prev.z)); prev = v; },
    });
    expect(p.corrections).toBeGreaterThan(0);
    expect(p.corrections).toBeLessThan(8);
    expect(Math.hypot(p.state!.x - s.x, p.state!.y - s.y, p.state!.z - s.z)).toBeLessThan(0.001);
    const v = p.viewPos();
    expect(Math.hypot(v.x - s.x, v.y - s.y, v.z - s.z)).toBeLessThan(0.01);
    expect(worst).toBeLessThan(0.15); // one 8 ms frame at 5 m/s is 0.04
  });

  test("death clears the state and respawn snaps to the new place", () => {
    const p = new Predictor(), a = newPlayerState();
    p.reset(1);
    a.x = 14; a.z = 20;
    expect(p.onServer(0, a)).toBe(true);
    p.advance(0.05, 0, () => ({ buttons: Btn.Fwd, slot: 0, yaw: 0, pitch: 0 }), () => {});
    expect(p.onServer(3, null)).toBe(false);
    expect(p.advance(0.05, 0, () => ({ buttons: 0, slot: 0, yaw: 0, pitch: 0 }), () => {})).toEqual([]);
    const b = newPlayerState(); b.x = -14; b.z = -20;
    expect(p.onServer(3, b)).toBe(true);
    expect(p.viewPos().x).toBe(-14);
  });

  test("pickups and damage reach the predicted state without a movement correction", () => {
    const { p } = simulate({ seconds: 2, lat: 10, jitter: 5, fps: () => 1 / 90, buttons: () => Btn.Fwd, server: (t, s) => { if (t === 120) { s.hp = 55; s.grenades = 3; } } });
    expect(p.state!.hp).toBe(55);
    expect(p.state!.grenades).toBe(3);
    expect(p.corrections).toBe(0);
  });
});

describe("interpolation", () => {
  const snap = (tick: number, x: number): Snapshot => ({ tick, ack: 0, self: null, props: [], chars: [{ id: 3, kind: 0, flags: 1, weapon: 0, hp: 1, x, y: 0, z: 0, yaw: 0, pitch: 0 }] });
  test("smooth, monotonic playback under jitter; the drawn position matches renderTick", () => {
    const it = new Interpolator(), r = rng(5), V = 6;
    const pipe = new Pipe<Snapshot>(3, 25, r);
    let lastTick = -Infinity, drawn = 0, late = 0;
    for (let now = 0, tick = 0; now < 8000; now++) {
      while ((tick + 2) * DT * 1000 <= now) { tick += 2; pipe.send(snap(tick, tick * DT * V), now); }
      for (const s of pipe.recv(now)) it.push(s, now);
      if (now % 7 || !it.ready) continue;
      it.update(now);
      expect(it.renderTick).toBeGreaterThanOrEqual(lastTick);
      lastTick = it.renderTick;
      const c = it.sample().chars[0];
      if (now > 2000 && c) { drawn++; expect(Math.abs(c.x - it.renderTick * DT * V)).toBeLessThan(1e-6); if (it.renderTick > it.latest!.tick) late++; }
    }
    expect(drawn).toBeGreaterThan(700);
    expect(late / drawn).toBeLessThan(0.05); // almost never has to extrapolate
    expect(it.delay / TICK_RATE).toBeGreaterThan(0.034);
    expect(it.delay / TICK_RATE).toBeLessThan(0.121);
  });
  test("a clean LAN keeps the delay near its minimum", () => {
    const it = new Interpolator();
    for (let i = 1; i < 300; i++) { it.push(snap(i * 2, 0), i * 16.667 + 1); it.update(i * 16.667 + 1); }
    expect(it.delay / TICK_RATE).toBeLessThan(0.045);
  });
  test("angles take the short way and quaternions stay unit length", () => {
    expect(lerpAngle(3.1, -3.1, 0.5)).toBeCloseTo(Math.PI, 2);
    const q = slerp({ x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: -0.7071, z: 0, w: -0.7071 }, 0.5);
    expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 6);
    expect(q.y).toBeCloseTo(Math.sin(Math.PI / 8), 3);
  });
});

describe("input", () => {
  test("a click shorter than a frame, and a double click between two steps, all reach the simulation", () => {
    const g = globalThis as Record<string, unknown>;
    const hadDoc = "document" in g, hadWin = "window" in g;
    if (!hadDoc) g.document = new EventTarget();
    if (!hadWin) g.window = new EventTarget();
    try {
      const nop = () => {};
      const i = new Input(new EventTarget() as unknown as HTMLElement, { lockChange: nop, scores: nop, chat: nop, fireClick: nop }, true);
      i.set("Mouse0", true); i.set("Mouse0", false);
      expect([i.step().buttons, i.step().buttons]).toEqual([Btn.Fire, 0]);
      i.set("Mouse0", true); i.set("Mouse0", false); i.set("Mouse0", true); i.set("KeyW", true);
      expect([i.step().buttons, i.step().buttons, i.step().buttons]).toEqual([Btn.Fire | Btn.Fwd, Btn.Fwd, Btn.Fire | Btn.Fwd]);
      i.set("ArrowUp", true); i.set("KeyW", false); // two keys for one action
      expect(i.step().buttons).toBe(Btn.Fire | Btn.Fwd);
      i.select(2);
      expect([i.step().slot, i.step().slot]).toEqual([3, 0]);
      i.look(5000, 0); expect(i.yaw).toBe(0); // glitch ignored
    } finally { if (!hadDoc) delete g.document; if (!hadWin) delete g.window; }
  });
});
