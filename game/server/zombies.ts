// Waves, zombie behaviour and thrown snowballs. Zombies use the same movement physics as players.
import { BODY_Y, DT, EYE_Y, GRAVITY, HEAD_Y, MAX_LIVE_ZOMBIES, TICK_RATE, WAVE_BREAK } from "../shared/constants";
import { traceChar, traceWorld } from "../shared/ballistics";
import { moveCharacter } from "../shared/movement";
import { KINDS, Kind, PropKind, type PropSnap, type V3 } from "../shared/types";
import { PROPS } from "../shared/world";
import { ZombieChar, type PlayerChar } from "./entities";
import { LiveField, getNav, type Nav } from "./nav";
import { W_ZOMBIE, type Room } from "./room";

const sec = (s: number) => Math.round(s * TICK_RATE);
const THROW_SPEED = 19;
const DENIED = 40; // thinking steps (20 per second) before a zombie that cannot reach its target throws instead
const MAX_WAVE_SIZE = 160;
const NEAR = 15, FAR = 45; // where zombies like to appear, metres from the nearest player

interface Snowball { id: number; by: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; dmg: number }

/** Low (or high) ballistic arc from a to b at a fixed speed, or null when out of range. */
export function lob(a: V3, b: V3, speed: number, high = false): V3 | null {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, h = Math.hypot(dx, dz);
  if (h < 0.1) return null;
  const s2 = speed * speed, disc = s2 * s2 - GRAVITY * (GRAVITY * h * h + 2 * dy * s2);
  if (disc < 0) return null;
  const tan = (s2 + (high ? 1 : -1) * Math.sqrt(disc)) / (GRAVITY * h), vh = speed / Math.sqrt(1 + tan * tan);
  return { x: (dx / h) * vh, y: vh * tan, z: (dz / h) * vh };
}

/** What wave n consists of for this many players, in spawn order. */
export function waveKinds(n: number, players: number): Kind[] {
  const size = Math.min(MAX_WAVE_SIZE, Math.round((5 + 3 * n) * (0.65 + 0.35 * players)));
  const brutes = n < 3 ? 0 : Math.floor(n / 3) + (n % 5 === 0 ? 1 + Math.ceil(players / 2) : 0);
  const out: Kind[] = [];
  for (let i = 0; i < size; i++) {
    const r = Math.random();
    const thrower = n >= 4 ? Math.min(0.2, 0.05 + 0.02 * (n - 3)) : 0, runner = n >= 2 ? Math.min(0.45, 0.1 * (n - 1)) : 0;
    out.push(r < thrower ? Kind.Thrower : r < thrower + runner ? Kind.Runner : Kind.Walker);
  }
  for (let i = 0; i < Math.min(brutes, size); i++) out[Math.floor(((i + 1) / (brutes + 1)) * size)] = Kind.Brute;
  return out;
}

export class Horde {
  /** Players who died in the running wave: no re-entry until it is over, also not by rejoining. */
  readonly fallen = new Set<number>();
  private readonly nav: Nav;
  private readonly field: LiveField;
  private readonly bigField: LiveField;
  private queue: Kind[] = [];
  private nextSpawn = 0;
  private nextId = 1000;
  private balls: Snowball[] = [];

  constructor(private readonly room: Room) {
    this.nav = getNav(room.map);
    this.field = new LiveField(this.nav, false, 30, 1200);
    this.bigField = new LiveField(this.nav, true, 30, 1200);
  }
  scoreOf(kind: number) { return KINDS[kind].score; }
  zombies(): ZombieChar[] { const o: ZombieChar[] = []; for (const c of this.room.chars.values()) if (c instanceof ZombieChar) o.push(c); return o; }

  reset() { this.fallen.clear(); this.queue = []; this.balls = []; }

  // ---------------------------------------------------------------- waves

  startWave(n: number) {
    const { room } = this, g = room.game;
    this.queue = waveKinds(n, room.members.size);
    g.wave = n; g.phase = "playing"; g.endsAt = 0; g.zombiesLeft = this.queue.length;
    room.respawnAll();
    room.emit({ k: "wave", n, count: this.queue.length });
    room.gameChanged();
    this.nextSpawn = room.tick;
  }

  rules() {
    const { room } = this, g = room.game;
    if (!room.members.size) return;
    if (g.phase === "break") { if (room.tick >= g.endsAt) this.startWave(g.wave + 1); return; }
    const live = this.zombies().length, left = live + this.queue.length;
    if (left !== g.zombiesLeft) { g.zombiesLeft = left; room.gameChanged(); }
    if (left === 0) {
      g.phase = "break"; g.endsAt = room.tick + sec(WAVE_BREAK); g.bestWave = Math.max(g.bestWave, g.wave);
      this.fallen.clear();
      room.emit({ k: "waveClear", n: g.wave });
      room.heal();
      room.respawnAll();
      room.gameChanged();
    } else if (this.queue.length && live < MAX_LIVE_ZOMBIES && room.tick >= this.nextSpawn) {
      this.nextSpawn = room.tick + sec(Math.max(0.18, 0.9 - g.wave * 0.06) / Math.sqrt(room.members.size));
      this.spawnZombie(this.queue.shift()!);
    }
  }

  /** Out of the snow 15 to 45 m from the nearest player where possible, and never closer in plain view. */
  private freeSpawn(): V3 | null {
    const { room } = this, pl = room.players(), pts: { p: V3; d: number; w: number }[] = [];
    const seen = (p: V3) => pl.some((c) => room.sight({ x: c.s.x, y: c.s.y + EYE_Y, z: c.s.z }, { x: p.x, y: p.y + HEAD_Y, z: p.z }));
    for (const p of room.map.zombieSpawns) {
      let d = 999;
      for (const c of pl) d = Math.min(d, Math.hypot(c.s.x - p.x, c.s.z - p.z));
      if (d < 11 || (d < NEAR && seen(p))) continue;
      // Hidden places are three times as likely as visible ones. Far ones only count when nothing else is left.
      pts.push({ p, d, w: d > FAR ? 0 : d < NEAR ? 1 : seen(p) ? 1 : 3 });
    }
    const taken = (p: V3) => {
      for (const c of room.chars.values()) if (Math.hypot(c.s.x - p.x, c.s.z - p.z) < 1.9) return true;
      for (const q of room.props.values()) { const t = q.body.translation(); if (Math.hypot(t.x - p.x, t.z - p.z) < 1.7) return true; }
      return false;
    };
    const free = pts.filter((o) => !taken(o.p));
    let sum = free.reduce((n, o) => n + o.w, 0) * Math.random();
    for (const o of free) if (o.w > 0 && (sum -= o.w) <= 0) return o.p;
    // Better wait for a good place to clear than to start a long march.
    if (pts.some((o) => o.w > 0)) return null;
    return free.sort((a, b) => a.d - b.d)[Math.floor(Math.random() * Math.min(3, free.length))]?.p ?? null;
  }

  spawnZombie(kind: Kind, at?: V3): ZombieChar | null {
    const { room } = this, p = at ?? this.freeSpawn();
    if (!p) { this.queue.push(kind); return null; }
    if (this.nextId > 60000) this.nextId = 1000;
    const z = new ZombieChar(this.nextId++, kind, room.sim, { x: p.x, y: p.y + 0.02, z: p.z }, room.tick, sec(0.8), 1 + 0.05 * Math.max(0, room.game.wave - 1));
    z.yaw = Math.atan2(p.x, p.z);
    room.add(z);
    room.emit({ k: "spawn", id: z.id, kind, p: [p.x, p.y, p.z] });
    return z;
  }

  // ---------------------------------------------------------------- behaviour

  step() {
    const { room } = this, zs = this.zombies(), pl = room.players();
    if (zs.length && pl.length) {
      // One of the two at a time, so that their work never falls on the same tick.
      const targets = pl.map((p) => p.s), brutes = zs.some((z) => z.kind === Kind.Brute);
      if (this.field.working || !this.bigField.working) this.field.update(room.tick, room.sim, targets);
      if (brutes && !this.field.working) this.bigField.update(room.tick, room.sim, targets);
    }
    for (const z of zs) {
      this.stepZombie(z, zs, pl);
      if (z.alive) z.sync();
    }
    this.stepBalls();
  }

  private stepZombie(z: ZombieChar, zs: ZombieChar[], pl: PlayerChar[]) {
    const { room } = this, t = room.tick, s = z.s, k = KINDS[z.kind];
    let target: PlayerChar | null = null, td = Infinity;
    for (const p of pl) { const d = Math.hypot(p.s.x - s.x, (p.s.y - s.y) * 1.5, p.s.z - s.z); if (d < td) { td = d; target = p; } }
    let speed = k.speed, wx = 0, wz = 0, jump = false;

    if (z.mode === "rise") { if (t >= z.until) z.mode = "chase"; }
    else if (z.mode === "windup") {
      const p = room.chars.get(z.target) as PlayerChar | undefined;
      if (p) this.face(z, p.s, 9);
      if (z.attack === "melee" && p) { wx = p.s.x - s.x; wz = p.s.z - s.z; speed *= 0.45; }
      if (t >= z.until) { z.mode = "chase"; if (p) this.strike(z, p); }
    } else if (target) {
      if ((t + z.id) % 6 === 0) this.think(z, target, zs);
      wx = z.wx; wz = z.wz;
      if (z.jump) { jump = true; z.jump = false; }
      if (t >= z.readyAt) this.tryAttack(z, target, td);
      this.face(z, td < 5 ? target.s : { x: s.x + wx, y: 0, z: s.z + wz }, 6);
    }
    if (t < z.staggerUntil) speed *= 0.3;
    const l = Math.hypot(wx, wz);
    if (l > 1e-3) { wx /= l; wz /= l; } else { wx = wz = 0; speed = 0; }
    const r = moveCharacter(s, wx, wz, speed, jump, z.dims, room.env(z.id), DT);
    room.afterMove(z, r);
    if (z.alive && z.mode === "chase" && target) this.unstick(z, target, td);
  }

  private face(z: ZombieChar, p: V3, rate: number) {
    const dx = p.x - z.s.x, dz = p.z - z.s.z;
    if (Math.hypot(dx, dz) < 0.05) return;
    let d = Math.atan2(-dx, -dz) - z.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    z.yaw += Math.max(-rate * DT, Math.min(rate * DT, d));
  }

  private think(z: ZombieChar, target: PlayerChar, zs: ZombieChar[]) {
    const { room } = this, s = z.s, p = target.s, big = z.kind === Kind.Brute;
    let gx = p.x - s.x, gz = p.z - s.z;
    const h = Math.hypot(gx, gz);
    const see = h < 22 && room.sight({ x: s.x, y: s.y + 0.5, z: s.z }, { x: p.x, y: p.y + 0.5, z: p.z });
    if (z.kind === Kind.Thrower && see && h < 15 && h > 6) { z.wx = z.wz = 0; return; } // stand and throw
    if (!(see && h < 8 && Math.abs(p.y - s.y) < 0.7 && room.tick >= z.navOnlyUntil)) {
      const f = (big ? this.bigField : this.field).current, n = this.nav.find(s.x, s.y, s.z, big);
      if (f && n >= 0) {
        const nx = f.next[n];
        const w = this.nav.nodes[nx >= 0 ? nx : n];
        if (nx >= 0) { gx = w.x - s.x; gz = w.z - s.z; }
        // At the end of the path, or no path at all: the player stands where nobody can walk to.
        if (nx < 0 && !this.canHit(z, target, 0)) z.denied++; else z.denied = 0;
      }
    } else z.denied = 0;
    if (z.denied > DENIED && h < 7) { gx = -gx; gz = -gz; } // step back for a clear throw
    let l = Math.hypot(gx, gz) || 1;
    gx /= l; gz /= l;
    // Keep some distance from the others so that a crowd spreads out.
    for (const o of zs) {
      if (o === z) continue;
      const dx = s.x - o.s.x, dz = s.z - o.s.z, d = Math.hypot(dx, dz), R = z.dims.r + o.dims.r + 0.35;
      if (d < R && d > 0.01 && Math.abs(o.s.y - s.y) < 1.5) { const k = ((R - d) / R) * 0.9; gx += (dx / d) * k; gz += (dz / d) * k; }
    }
    if (room.tick < z.detourUntil) { gx = gx * 0.4 + z.dx; gz = gz * 0.4 + z.dz; }
    l = Math.hypot(gx, gz);
    z.wx = l > 0.05 ? gx / l : 0; z.wz = l > 0.05 ? gz / l : 0;
  }

  private unstick(z: ZombieChar, target: PlayerChar, td: number) {
    const { room } = this, t = room.tick, s = z.s;
    if (td < z.best - 0.5) { z.best = td; z.bestAt = t; }
    if (t >= z.checkAt) {
      const moved = Math.hypot(s.x - z.px, s.z - z.pz), idle = z.wx === 0 && z.wz === 0;
      z.px = s.x; z.pz = s.z; z.checkAt = t + 90;
      if (moved < 0.35 && !idle && td > z.dims.r + target.dims.r + 0.3) {
        z.stuck++;
        z.navOnlyUntil = t + 240;
        if (s.grounded && Math.random() < 0.6) z.jump = true;
        const side = Math.random() < 0.5 ? 1 : -1;
        z.dx = -z.wz * side; z.dz = z.wx * side; z.detourUntil = t + 50;
      } else z.stuck = 0;
    }
    // Safety net so that a wave can always end: nowhere for a long time -> climb out of the snow elsewhere.
    if (z.stuck >= 6 && t - z.bestAt > sec(12) && td > 6 && z.kind !== Kind.Thrower) {
      const p = this.freeSpawn();
      if (p) {
        const hp = z.hp / z.maxHp;
        room.remove(z);
        const n = this.spawnZombie(z.kind, p);
        if (n) n.hp = n.maxHp * hp;
      }
    }
    if (t - z.bestAt > sec(20)) { z.best = td; z.bestAt = t; }
  }

  private reach(z: ZombieChar, p: PlayerChar) { return z.dims.r + p.dims.r + 0.45 + 0.3 * z.scale; }
  /** Distance between body centres, plus a clear line. */
  private canHit(z: ZombieChar, p: PlayerChar, extra: number): boolean {
    const a = { x: z.s.x, y: z.s.y + BODY_Y * z.scale, z: z.s.z }, b = { x: p.s.x, y: p.s.y + BODY_Y, z: p.s.z };
    if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > this.reach(z, p) + extra) return false;
    const h = { x: z.s.x, y: z.s.y + HEAD_Y * z.scale, z: z.s.z };
    return this.room.sight(a, b) || this.room.sight(h, { x: p.s.x, y: p.s.y + HEAD_Y, z: p.s.z });
  }
  private tryAttack(z: ZombieChar, p: PlayerChar, td: number) {
    const { room } = this;
    if (td < 5 && this.canHit(z, p, 0)) z.attack = "melee";
    else if ((z.kind === Kind.Thrower ? td > 4 : z.denied > DENIED) && (room.tick + z.id) % 12 === 0 && this.aimThrow(z, p)) z.attack = "throw";
    else return;
    z.mode = "windup"; z.target = p.id;
    z.until = room.tick + sec(z.attack === "throw" ? 0.5 : z.kind === Kind.Brute ? 0.55 : 0.35);
    z.readyAt = z.until + sec(z.attack === "throw" ? 2 : z.kind === Kind.Brute ? 1.1 : 0.7);
    room.emit({ k: "swing", id: z.id });
  }

  private hand(z: ZombieChar): V3 { return { x: z.s.x, y: z.s.y + (HEAD_Y + 0.55) * z.scale, z: z.s.z }; }
  /** Launch velocity that meets the moving player, if the view is clear. */
  private aimThrow(z: ZombieChar, p: PlayerChar): V3 | null {
    const a = this.hand(z), c = { x: p.s.x, y: p.s.y + 1, z: p.s.z };
    if (!this.room.sight(a, c)) {
      if (z.denied <= DENIED) return null;
      const v = lob(a, c, THROW_SPEED, true); // over the edge that hides them
      return v && this.arcClear(a, v, c) ? v : null;
    }
    let v = lob(a, c, THROW_SPEED);
    for (let i = 0; i < 2 && v; i++) {
      const t = Math.hypot(c.x - a.x, c.z - a.z) / Math.hypot(v.x, v.z);
      v = lob(a, { x: c.x + p.s.vx * t * 0.8, y: c.y, z: c.z + p.s.vz * t * 0.8 }, THROW_SPEED);
    }
    return v;
  }
  /** Does a ball thrown like this come down at c before it hits anything? */
  private arcClear(a: V3, v: V3, c: V3): boolean {
    const T = Math.hypot(c.x - a.x, c.z - a.z) / Math.hypot(v.x, v.z), n = Math.ceil(T / 0.06);
    let p = a;
    for (let i = 1; i <= n; i++) {
      const t = (T * i) / n, q = { x: a.x + v.x * t, y: a.y + v.y * t - 0.5 * GRAVITY * t * t, z: a.z + v.z * t };
      if (traceWorld(this.room.sim, p, q)) return Math.hypot(q.x - c.x, q.y - c.y, q.z - c.z) < 1.2;
      p = q;
    }
    return true;
  }
  private strike(z: ZombieChar, p: PlayerChar) {
    const { room } = this, dmg = z.attack === "throw" && z.kind !== Kind.Thrower ? 12 : KINDS[z.kind].damage;
    if (z.attack === "throw") {
      const v = this.aimThrow(z, p);
      if (!v) return;
      const a = this.hand(z), e = () => (Math.random() - 0.5) * 0.9;
      this.balls.push({ id: room.tempId(), by: z.id, ...a, vx: v.x + e(), vy: v.y + e() * 0.5, vz: v.z + e(), age: 0, dmg });
      return;
    }
    if (!this.canHit(z, p, 0.35)) return;
    const dx = p.s.x - z.s.x, dz = p.s.z - z.s.z, l = Math.hypot(dx, dz) || 1, J = 260 * z.scale * z.scale;
    const imp = { x: (dx / l) * J, y: J * 0.3, z: (dz / l) * J };
    if (p.s.protect <= 0) room.knock(p, imp.x, imp.y, imp.z);
    room.damage(p, dmg, { by: z.id, w: W_ZOMBIE, head: false, p: { x: p.s.x, y: p.s.y + 1, z: p.s.z }, from: { x: z.s.x, y: z.s.y + 1, z: z.s.z }, imp });
  }

  // ---------------------------------------------------------------- snowballs

  private stepBalls() {
    if (!this.balls.length) return;
    const { room } = this, R = PROPS[PropKind.Snowball].hx, mass = PROPS[PropKind.Snowball].mass;
    this.balls = this.balls.filter((b) => {
      const end = { x: b.x + b.vx * DT, y: b.y + b.vy * DT - 0.5 * GRAVITY * DT * DT, z: b.z + b.vz * DT };
      b.vy -= GRAVITY * DT; b.age += DT;
      const w = traceWorld(room.sim, b, end);
      let hit: PlayerChar | null = null, bt = w ? w.t : Infinity;
      for (const p of room.players()) {
        const c0 = p.at(room.tick - 1) ?? p.s, h = traceChar(b, end, c0, p.s, 1 + R * 0.6); // spheres grown by the ball
        if (h && h.t < bt) { bt = h.t; hit = p; }
      }
      if (!w && !hit) { b.x = end.x; b.y = end.y; b.z = end.z; return b.age < 6 && b.y > -5; }
      const p = { x: b.x + (end.x - b.x) * bt, y: b.y + (end.y - b.y) * bt, z: b.z + (end.z - b.z) * bt };
      const imp = { x: b.vx * mass, y: b.vy * mass, z: b.vz * mass };
      if (hit) {
        if (hit.s.protect <= 0) room.knock(hit, imp.x * 2, Math.max(0, imp.y), imp.z * 2);
        room.damage(hit, b.dmg, { by: b.by, w: W_ZOMBIE, head: false, p, from: { x: p.x - b.vx * 0.3, y: p.y, z: p.z - b.vz * 0.3 }, imp });
      } else room.propAt(w!.collider.handle)?.body.applyImpulseAtPoint(imp, p, true);
      room.emit({ k: "splat", p: [p.x, p.y, p.z] });
      return false;
    });
  }
  snapshot(out: PropSnap[]) {
    for (const b of this.balls) out.push({ id: b.id, kind: PropKind.Snowball, x: b.x, y: b.y, z: b.z, q: { x: 0, y: 0, z: 0, w: 1 }, vx: b.vx, vy: b.vy, vz: b.vz });
  }
}
