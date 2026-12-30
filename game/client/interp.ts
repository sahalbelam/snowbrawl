// Snapshot buffer. Other characters and props are drawn a little in the past, between two real
// snapshots, and the exact (fractional) tick drawn is reported to the server for lag compensation.
import { TICK_RATE } from "../shared/constants";
import type { CharSnap, PropSnap, Quat, Snapshot } from "../shared/types";
import type { CharView } from "./contract";

const PER_MS = TICK_RATE / 1000;
const MIN_DELAY = 0.035 * TICK_RATE, MAX_DELAY = 0.12 * TICK_RATE; // ticks
const BASE_DELAY = 4.5; // two snapshots plus a little
const MAX_EXTRAPOLATE = 0.05 * TICK_RATE;
const TELEPORT = 4; // m between two snapshots

interface Entry { tick: number; snap: Snapshot; chars: Map<number, CharSnap>; props: Map<number, PropSnap> }

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
export function slerp(a: Quat, b: Quat, t: number): Quat {
  let c = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const s = c < 0 ? -1 : 1;
  c *= s;
  let ka = 1 - t, kb = t;
  if (c < 0.9995) { const th = Math.acos(c), sn = Math.sin(th); ka = Math.sin(ka * th) / sn; kb = Math.sin(kb * th) / sn; }
  kb *= s;
  const x = a.x * ka + b.x * kb, y = a.y * ka + b.y * kb, z = a.z * ka + b.z * kb, w = a.w * ka + b.w * kb, l = Math.hypot(x, y, z, w) || 1;
  return { x: x / l, y: y / l, z: z / l, w: w / l };
}

export class Interpolator {
  /** Fractional server tick being drawn. This is Cmd.viewTick. */
  renderTick = 0;
  delay = MIN_DELAY;
  private buf: Entry[] = [];
  private offset = 0; // server tick at performance.now() = 0, for the fastest packets
  private late = 0; // recent worst lateness in ticks
  private last = 0;
  private started = false;

  reset() { this.buf = []; this.started = false; this.late = 0; this.delay = MIN_DELAY; this.renderTick = 0; }
  get ready() { return this.started && this.buf.length > 0; }
  get latest(): Snapshot | null { return this.buf.at(-1)?.snap ?? null; }
  /** Best estimate of the server's current tick (minus one-way latency). */
  serverTick(now: number) { return now * PER_MS + this.offset; }

  push(s: Snapshot, now: number) {
    const prev = this.buf.at(-1);
    if (prev && s.tick <= prev.tick) return;
    const sample = s.tick - now * PER_MS;
    if (!this.started) {
      this.started = true; this.offset = sample; this.last = now;
      this.renderTick = s.tick - this.delay;
    } else {
      const d = sample - this.offset;
      // Early packets show the true clock, late ones only show jitter: follow them slowly (drift).
      this.offset += Math.abs(d) > TICK_RATE ? d : d > 0 ? d * 0.25 : d * 0.004;
      this.late = Math.max(this.late * 0.992, Math.min(MAX_DELAY, Math.max(0, this.offset - sample)));
    }
    this.buf.push({ tick: s.tick, snap: s, chars: new Map(s.chars.map((c) => [c.id, c])), props: new Map(s.props.map((p) => [p.id, p])) });
  }

  /** Advance the playback clock. Time never runs backwards; it only speeds up or slows down slightly. */
  update(now: number) {
    if (!this.started) return;
    const dt = Math.max(0, now - this.last);
    this.last = now;
    const want = Math.max(MIN_DELAY, Math.min(MAX_DELAY, BASE_DELAY + this.late));
    const step = want > this.delay ? dt * 0.03 : dt * 0.004; // grow fast, shrink slowly
    this.delay += Math.max(-step, Math.min(step, want - this.delay));
    const target = this.serverTick(now) - this.delay;
    let t = this.renderTick + dt * PER_MS;
    const err = target - t;
    t += Math.abs(err) > TICK_RATE * 0.25 ? err : err * Math.min(1, dt * 0.008);
    const newest = this.buf.at(-1)?.tick ?? t;
    this.renderTick = Math.max(this.renderTick, Math.min(t, newest + MAX_EXTRAPOLATE));
    if (target < this.renderTick - TICK_RATE) this.renderTick = target; // server restarted its clock
    while (this.buf.length > 2 && this.buf[1].tick <= this.renderTick) this.buf.shift();
  }

  /** Characters (the local player included) and props at renderTick. Name, colour and label are left for the engine. */
  sample(): { chars: CharView[]; props: PropSnap[] } {
    const chars: CharView[] = [], props: PropSnap[] = [];
    const a = this.buf[0], b = this.buf[1] ?? a;
    if (!a) return { chars, props };
    const span = b.tick - a.tick, t = span > 0 ? Math.max(0, (this.renderTick - a.tick) / span) : 0; // > 1 extrapolates
    const k = Math.min(1, t);
    const only = t >= 1 ? b : a; // entities that exist in just one of the two
    for (const [id, cb] of b.chars) {
      const ca = a.chars.get(id);
      if (!ca && only !== b) continue;
      chars.push(this.char(ca ?? cb, cb, t, span));
    }
    for (const [id, pb] of b.props) {
      const pa = a.props.get(id);
      if (!pa && only !== b) continue;
      props.push(this.prop(pa ?? pb, pb, t, k));
    }
    if (only === a && b !== a) {
      for (const [id, c] of a.chars) if (!b.chars.has(id)) chars.push(this.char(c, c, 0, span));
      for (const [id, p] of a.props) if (!b.props.has(id)) props.push(p);
    }
    return { chars, props };
  }
  private char(a: CharSnap, b: CharSnap, t: number, span: number): CharView {
    const jump = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > TELEPORT;
    if (jump) { a = b; }
    const k = Math.min(1, t), sec = span > 0 ? span / TICK_RATE : 1;
    return {
      id: b.id, kind: b.kind, flags: t >= 0.5 ? b.flags : a.flags, weapon: t >= 0.5 ? b.weapon : a.weapon, hp: b.hp,
      x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
      vx: (b.x - a.x) / sec, vy: (b.y - a.y) / sec, vz: (b.z - a.z) / sec,
      yaw: lerpAngle(a.yaw, b.yaw, k), pitch: a.pitch + (b.pitch - a.pitch) * k, color: "", name: "", label: false,
    };
  }
  private prop(a: PropSnap, b: PropSnap, t: number, k: number): PropSnap {
    if (a === b) return b;
    if (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) > TELEPORT) return b;
    return { id: b.id, kind: b.kind, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, q: slerp(a.q, b.q, k), vx: b.vx, vy: b.vy, vz: b.vz };
  }
}
