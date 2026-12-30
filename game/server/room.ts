// One match: its own physics world, authoritative players, bullets, props, game rules.
import {
  CHAR_HEIGHT, DT, EXPLOSION_DAMAGE, EXPLOSION_IMPULSE, EXPLOSION_R, EYE_Y, FALL_DAMAGE_PER_MS, FALL_SAFE_SPEED, FFA_FRAG_LIMIT,
  FFA_RESPAWN, FFA_TIME_LIMIT, GRENADE_FUSE, GRENADE_R, GRENADE_SPEED, HEAD_R, HEAD_Y, BODY_Y, BODY_R, MAX_GRENADES, MAX_HP, MAX_PLAYERS,
  MAX_REWIND_TICKS, RESTART_DELAY, SNAPSHOT_EVERY, TICK_RATE, WAVE_BREAK,
} from "../shared/constants";
import { BULLET_LIFE, bulletDamage, flyBullet, newBullet, ricochet, traceChar, traceWorld, type Bullet } from "../shared/ballistics";
import type { GameMap, MapId, Spawn } from "../shared/map";
import { MAPS } from "../shared/maps";
import type { Blocker, MoveEnv, MoveResult } from "../shared/movement";
import { stepPlayer, type Shot } from "../shared/player";
import { encodeShared, encodeSnapshot } from "../shared/protocol";
import {
  Btn, CF, PropKind, type CharSnap, type Cmd, type GameEvent, type GameInfo, type Mode, type PropSnap, type RoomInfo, type RosterEntry, type T3, type V3,
} from "../shared/types";
import { WEAPONS, aimDir } from "../shared/weapons";
import { PROPS, RAPIER, STATIC_ONLY, SimWorld, yawQuat } from "../shared/world";
import { PlayerChar, ZombieChar, type Char, type Client, type Member, type PropEnt } from "./entities";
import { Horde } from "./zombies";

const sec = (s: number) => Math.round(s * TICK_RATE);
const t3 = (p: V3): T3 => [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)];
const QUEUE_MAX = 32, CREDIT_MAX = 14;
export const W_EXPLOSION = -1, W_FALL = -2, W_ZOMBIE = -3, W_CRUSH = -4;

interface LiveBullet { b: Bullet; owner: number }
interface Boom { at: number; p: V3; by: number }
interface Hit { by: number; w: number; head: boolean; p: V3; from: V3; imp: V3 }
interface Addressed { e: GameEvent; to: number; not: number } // 0 = everyone / nobody

export class Room {
  readonly map: GameMap;
  readonly sim: SimWorld;
  readonly members = new Map<number, Member>();
  readonly chars = new Map<number, Char>();
  readonly game: GameInfo;
  tick = 0;
  readonly props = new Map<number, PropEnt>();
  private readonly byCollider = new Map<number, PropEnt>();
  private propRespawn: { at: number; spawn: number }[] = [];
  private bullets: LiveBullet[] = [];
  private shots: { shot: Shot; owner: number; view: number }[] = [];
  private booms: Boom[] = [];
  private events: Addressed[] = [];
  private pickups: boolean[];
  private pickupAt: number[];
  private blockers: Blocker[] = [];
  private nextTempProp = 1000;
  private rosterDirty = false;
  private gameDirty = false;
  readonly horde: Horde | null;

  constructor(readonly id: string, readonly name: string, readonly mode: Mode, mapId: MapId = "frost", private readonly changed: () => void = () => {}) {
    this.map = MAPS[mapId];
    this.sim = new SimWorld(this.map);
    this.pickups = this.map.pickups.map(() => true);
    this.pickupAt = this.map.pickups.map(() => 0);
    this.game = { mode, phase: "playing", wave: 0, zombiesLeft: 0, endsAt: 0, winner: "", bestWave: 0 };
    this.horde = mode === "zombies" ? new Horde(this) : null;
    this.reset();
  }

  // ---------------------------------------------------------------- membership

  info(): RoomInfo { return { id: this.id, name: this.name, mode: this.mode, map: this.map.id, players: this.members.size, max: MAX_PLAYERS, wave: this.game.wave }; }
  get full() { return this.members.size >= MAX_PLAYERS; }

  join(client: Client) {
    const m: Member = {
      client, char: null, queue: [], seq: 0, credits: CREDIT_MAX, minQueue: 0, lastCmdTick: this.tick, respawnAt: 0, kills: 0, deaths: 0, score: 0,
    };
    this.members.set(client.id, m);
    // A lone player's warm-up does not eat into the match clock.
    if (this.mode === "ffa" && this.game.phase === "playing" && this.members.size === 2 && [...this.members.values()].every((x) => !x.kills)) this.game.endsAt = this.tick + sec(FFA_TIME_LIMIT);
    client.send({ t: "joined", room: this.info(), you: client.id, tick: this.tick, game: { ...this.game }, roster: this.roster(), pickups: [...this.pickups] });
    if (this.game.phase !== "over" && !this.horde?.fallen.has(client.id)) this.spawn(m);
    this.rosterDirty = this.gameDirty = true;
    this.changed();
  }
  leave(id: number) {
    const m = this.members.get(id);
    if (!m) return;
    if (m.char) this.remove(m.char);
    this.members.delete(id);
    this.rosterDirty = true;
    this.changed();
  }
  cmds(id: number, list: Cmd[]) {
    const m = this.members.get(id);
    if (!m) return;
    let last = m.queue.length ? m.queue[m.queue.length - 1].seq : m.seq;
    for (const c of list) if (c.seq > last) { m.queue.push(c); last = c.seq; }
    if (m.queue.length > QUEUE_MAX) m.queue.splice(0, m.queue.length - QUEUE_MAX);
  }
  broadcast(json: string) { for (const m of this.members.values()) m.client.sendText(json); }
  roster(): RosterEntry[] {
    return [...this.members.values()].map((m) => ({
      id: m.client.id, name: m.client.name, color: m.client.color, kills: m.kills, deaths: m.deaths, score: m.score, ping: m.client.ping, alive: !!m.char,
    }));
  }
  dispose() { this.sim.free(); }

  emit(e: GameEvent, to = 0, not = 0) { this.events.push({ e, to, not }); }
  gameChanged() { this.gameDirty = true; }

  // ---------------------------------------------------------------- spawning

  private spawn(m: Member) {
    if (m.char) this.remove(m.char);
    const sp = this.pickSpawn();
    const c = new PlayerChar(m.client.id, this.sim, sp.pos, sp.yaw, 2);
    this.chars.set(c.id, c);
    m.char = c; m.respawnAt = 0; m.lastCmdTick = this.tick;
    this.emit({ k: "spawn", id: c.id, kind: 0, p: t3(sp.pos) });
    this.rosterDirty = true;
  }
  /** FFA: somewhere safe but not at the far end of the map. Team mode: next free place around the start. */
  private pickSpawn(): Spawn {
    const list = this.mode === "ffa" ? this.map.playerSpawns : this.map.teamSpawns;
    const rated = list.map((s) => {
      let d = 200;
      for (const c of this.chars.values()) d = Math.min(d, Math.hypot(c.s.x - s.pos.x, c.s.y - s.pos.y, c.s.z - s.pos.z));
      return { s, d };
    }).sort((a, b) => a.d - b.d);
    const best = rated[rated.length - 1].s;
    if (this.mode === "zombies") return best;
    // Nobody within 22 m, preferably out of everyone's sight, and of those one of the nearer ones.
    // Always at least a few to choose from, or the enemy could wait at the only one.
    const safe = rated.filter((r) => r.d > 22), eye = (p: V3): V3 => ({ x: p.x, y: p.y + EYE_Y, z: p.z }), enemies = [...this.chars.values()];
    const hidden = safe.filter(({ s }) => !enemies.some((c) => this.sight(eye(c.s), eye(s.pos))));
    const pool = hidden.slice(0, Math.max(6, Math.ceil(hidden.length / 2)));
    for (let i = safe.length - 1; i >= 0 && pool.length < 4; i--) if (!pool.includes(safe[i])) pool.push(safe[i]); // seen, but from far away
    if (pool.length) return pool[Math.floor(Math.random() * pool.length)].s;
    const far = rated.filter((r) => r.d > 3).slice(-3);
    return far.length ? far[Math.floor(Math.random() * far.length)].s : best;
  }
  add(c: Char) { this.chars.set(c.id, c); }
  remove(c: Char) {
    this.chars.delete(c.id);
    c.destroy();
    if (c.kind === 0) { const m = this.members.get(c.id); if (m) m.char = null; }
  }
  /** Bring every dead player back (between waves, new match). */
  respawnAll(everyone = false) { for (const m of this.members.values()) if (everyone || !m.char) this.spawn(m); }

  /** Fresh match: scores, arena, phase. */
  reset() {
    for (const c of [...this.chars.values()]) this.remove(c);
    for (const p of [...this.props.values()]) this.removeProp(p);
    this.propRespawn = []; this.bullets = []; this.shots = []; this.booms = [];
    this.map.props.forEach((_, i) => this.addProp(i));
    this.pickups.forEach((on, i) => { if (!on) { this.pickups[i] = true; this.emit({ k: "pickup", i, on: true, by: 0 }); } });
    const g = this.game;
    g.winner = ""; g.wave = 0; g.zombiesLeft = 0;
    for (const m of this.members.values()) { m.kills = m.deaths = m.score = 0; }
    if (this.horde) { this.horde.reset(); g.phase = "break"; g.endsAt = this.tick + sec(WAVE_BREAK); }
    else { g.phase = "playing"; g.endsAt = this.tick + sec(FFA_TIME_LIMIT); }
    this.respawnAll(true);
    this.rosterDirty = this.gameDirty = true;
  }
  private finish(winner: string) {
    this.game.phase = "over"; this.game.winner = winner; this.game.endsAt = this.tick + sec(RESTART_DELAY);
    this.gameDirty = true;
  }

  // ---------------------------------------------------------------- props

  private addProp(spawn: number) {
    const s = this.map.props[spawn], d = PROPS[s.kind];
    const body = this.sim.addProp(s.kind, { x: s.pos.x, y: s.pos.y + d.hy + 0.005, z: s.pos.z }, yawQuat(s.yaw), true);
    this.register(spawn + 1, s.kind, body, spawn);
  }
  private register(id: number, kind: PropKind, body: RAPIER.RigidBody, spawn: number): PropEnt {
    const p: PropEnt = {
      id, kind, body, hp: PROPS[kind].hp, spawn, by: 0, byTick: 0, explodeAt: 0,
      dyn: {
        mass: PROPS[kind].mass,
        velAt: (q) => body.velocityAtPoint(q),
        push: (q, j) => body.applyImpulseAtPoint(j, q, true),
      },
    };
    this.props.set(id, p);
    this.byCollider.set(body.collider(0).handle, p);
    return p;
  }
  private removeProp(p: PropEnt) {
    this.byCollider.delete(p.body.collider(0).handle);
    this.props.delete(p.id);
    this.sim.removeBody(p.body);
  }
  propAt(collider: number) { return this.byCollider.get(collider); }

  private throwGrenade(c: PlayerChar) {
    const s = c.s, d = aimDir(c.yaw, Math.min(1.5, c.pitch + 0.12));
    const eye = { x: s.x, y: s.y + EYE_Y - 0.1, z: s.z }, reach = BODY_R + GRENADE_R + 0.12;
    const hit = this.sim.world.castShape(eye, { x: 0, y: 0, z: 0, w: 1 }, d, new RAPIER.Ball(GRENADE_R), 0.01, reach, true, undefined, STATIC_ONLY);
    const k = hit ? Math.max(0, hit.time_of_impact - 0.02) : reach;
    const body = this.sim.addProp(PropKind.Grenade, { x: eye.x + d.x * k, y: eye.y + d.y * k, z: eye.z + d.z * k }, yawQuat(0), true);
    body.setLinvel({ x: d.x * GRENADE_SPEED + s.vx, y: d.y * GRENADE_SPEED + s.vy, z: d.z * GRENADE_SPEED + s.vz }, true);
    body.setAngvel({ x: d.z * 12, y: 3, z: -d.x * 12 }, true);
    if (this.nextTempProp > 60000) this.nextTempProp = 1000;
    const p = this.register(this.nextTempProp++, PropKind.Grenade, body, -1);
    p.by = c.id; p.byTick = this.tick; p.explodeAt = this.tick + sec(GRENADE_FUSE);
    this.emit({ k: "throw", id: c.id });
  }
  damageProp(p: PropEnt, dmg: number, by: number, delay: number) {
    p.by = by; p.byTick = this.tick;
    if (!PROPS[p.kind].hp || p.hp <= 0) return;
    p.hp -= dmg;
    if (p.hp <= 0) p.explodeAt = this.tick + Math.max(1, sec(delay));
  }

  private stepProps() {
    for (const p of [...this.props.values()]) {
      const t = p.body.translation();
      if (p.explodeAt && this.tick >= p.explodeAt) {
        this.booms.push({ at: this.tick, p: { x: t.x, y: t.y, z: t.z }, by: p.by });
        this.removeProp(p);
        if (p.spawn >= 0) this.propRespawn.push({ at: this.tick + sec(20), spawn: p.spawn });
      } else if (t.y < -10 || !Number.isFinite(t.y)) {
        this.removeProp(p);
        if (p.spawn >= 0) this.propRespawn.push({ at: this.tick + sec(2), spawn: p.spawn });
      }
    }
    if (this.propRespawn.length) this.propRespawn = this.propRespawn.filter((r) => {
      if (this.tick < r.at) return true;
      const q = this.map.props[r.spawn].pos;
      for (const c of this.chars.values()) if (Math.hypot(c.s.x - q.x, c.s.y - q.y, c.s.z - q.z) < 3) return true;
      for (const o of this.props.values()) { const t = o.body.translation(); if (Math.hypot(t.x - q.x, t.y - q.y - 0.5, t.z - q.z) < 1.2) return true; }
      this.addProp(r.spawn);
      return false;
    });
  }

  // ---------------------------------------------------------------- damage

  private hostile(by: number, victim: Char): boolean {
    if (this.game.phase === "over") return false;
    if (by === victim.id || by === 0) return true;
    if (this.mode === "ffa") return true;
    return (victim.kind === 0) !== this.members.has(by); // players and zombies only hurt each other
  }

  damage(v: Char, amount: number, h: Hit) {
    if (!v.alive || amount <= 0 || !this.hostile(h.by, v)) return;
    const pl = v instanceof PlayerChar ? v : null;
    if (pl && pl.s.protect > 0) return;
    v.hp -= amount;
    if (pl) { pl.s.hp = Math.max(0, v.hp); this.emit({ k: "hurt", dmg: Math.round(amount), from: t3(h.from) }, v.id); }
    const kill = v.hp <= 0;
    if (h.by !== v.id && this.members.has(h.by)) this.emit({ k: "hit", id: v.id, head: h.head, dmg: Math.max(1, Math.round(amount)), kill, p: t3(h.p) }, h.by);
    if (kill) this.kill(v, h);
  }

  private kill(v: Char, h: Hit) {
    const s = v.s;
    this.emit({ k: "death", id: v.id, kind: v.kind, by: h.by, w: h.w, head: h.head, p: t3(s), v: t3({ x: s.vx, y: s.vy, z: s.vz }), i: t3(h.imp), yaw: +v.yaw.toFixed(3) });
    const killer = h.by !== v.id ? this.members.get(h.by) : undefined;
    if (killer) { killer.kills++; killer.score += this.horde && v.kind ? this.horde.scoreOf(v.kind) : 100; }
    const m = v.kind === 0 ? this.members.get(v.id) : undefined;
    this.remove(v);
    if (m) {
      m.deaths++;
      if (this.mode === "ffa") {
        m.respawnAt = this.tick + sec(FFA_RESPAWN);
        if (h.by === v.id || h.by === 0) m.score = Math.max(0, m.score - 100);
      } else this.horde!.fallen.add(m.client.id);
    } else this.gameDirty = true;
    this.rosterDirty = true;
    if (killer && this.mode === "ffa" && this.game.phase === "playing" && killer.kills >= FFA_FRAG_LIMIT) this.finish(killer.client.name);
  }

  knock(c: Char, jx: number, jy: number, jz: number) {
    const m = c.dims.mass;
    c.s.vx += jx / m; c.s.vy += jy / m; c.s.vz += jz / m;
    if (Math.hypot(jx, jy, jz) / m > 1.5) { // enough to lose footing: otherwise traction would cancel it at once
      c.s.grounded = 0; c.s.air = 1;
      if (c.s.vy < 1) c.s.vy = 1;
    }
    if (c instanceof ZombieChar) c.staggerUntil = Math.max(c.staggerUntil, this.tick + Math.min(48, Math.round((Math.hypot(jx, jz) / m) * 60)));
  }

  private clear(a: V3, b: V3) {
    const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
    const h = this.sim.world.castRay(new RAPIER.Ray(a, d), 1, true, undefined, STATIC_ONLY);
    return !h || h.timeOfImpact > 0.999;
  }

  explode(p: V3, by: number) {
    this.emit({ k: "boom", p: t3(p), r: EXPLOSION_R });
    const from = { x: p.x, y: p.y + 0.05, z: p.z };
    for (const c of [...this.chars.values()]) {
      if (this.mode === "zombies" && c.kind === 0 && by !== c.id && by !== 0) continue; // no friendly fire
      const k = c.scale, body = { x: c.s.x, y: c.s.y + BODY_Y * k, z: c.s.z }, head = { x: c.s.x, y: c.s.y + HEAD_Y * k, z: c.s.z };
      const db = Math.hypot(body.x - p.x, body.y - p.y, body.z - p.z), dh = Math.hypot(head.x - p.x, head.y - p.y, head.z - p.z);
      const dist = Math.max(0, Math.min(db - BODY_R * k, dh - HEAD_R * k));
      if (dist >= EXPLOSION_R) continue;
      const exposed = (this.clear(from, body) ? 0.65 : 0) + (this.clear(from, head) ? 0.35 : 0);
      if (!exposed) continue;
      const fall = (1 - dist / EXPLOSION_R) * exposed, l = db || 1, J = EXPLOSION_IMPULSE * fall;
      const imp = { x: ((body.x - p.x) / l) * J, y: ((body.y - p.y) / l) * J + J * 0.25, z: ((body.z - p.z) / l) * J };
      this.knock(c, imp.x, imp.y, imp.z);
      this.damage(c, EXPLOSION_DAMAGE * fall * (c.id === by ? 0.5 : 1), { by, w: W_EXPLOSION, head: false, p: body, from: p, imp });
    }
    for (const q of this.props.values()) {
      const col = q.body.collider(0), near = col.projectPoint(p, true)?.point ?? q.body.translation(), c = q.body.worldCom();
      const dist = Math.hypot(near.x - p.x, near.y - p.y, near.z - p.z);
      if (dist >= EXPLOSION_R || !this.clear(from, c)) continue;
      const d = PROPS[q.kind], area = d.shape === "ball" ? Math.PI * d.hx * d.hx : 4 * d.hx * d.hy, fall = 1 - dist / EXPLOSION_R;
      const J = Math.min(EXPLOSION_IMPULSE * 0.5 * area * fall, d.mass * 16); // blast pressure acts on the exposed area
      let dx = c.x - p.x, dy = c.y - p.y + 0.3, dz = c.z - p.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l; dy /= l; dz /= l;
      const at = { x: (near.x + c.x) / 2, y: (near.y + c.y) / 2, z: (near.z + c.z) / 2 }; // off centre: it tumbles
      q.body.applyImpulseAtPoint({ x: dx * J, y: dy * J, z: dz * J }, at, true);
      if (d.hp) this.damageProp(q, EXPLOSION_DAMAGE * fall, by, 0.08 + Math.random() * 0.12);
      else { q.by = by; q.byTick = this.tick; }
    }
  }

  /** Falling, crates and the void, identical for players and zombies. */
  afterMove(c: Char, r: MoveResult) {
    const s = c.s, imp = { x: 0, y: 0, z: 0 };
    if (r.landed > FALL_SAFE_SPEED) this.damage(c, (r.landed - FALL_SAFE_SPEED) * FALL_DAMAGE_PER_MS, { by: c.id, w: W_FALL, head: false, p: s, from: s, imp });
    if (c.alive && r.crush > 300 && this.tick - c.crushAt > 30) {
      c.crushAt = this.tick;
      let by = 0, bd = 9; // whoever sent the nearest moving prop flying gets the credit
      for (const p of this.props.values()) {
        const t = p.body.translation(), d = Math.hypot(t.x - s.x, t.y - s.y - 0.9, t.z - s.z);
        if (d < bd && this.tick - p.byTick < sec(6)) { bd = d; by = p.by; }
      }
      this.damage(c, Math.min(120, (r.crush - 300) * 0.05), { by, w: W_CRUSH, head: false, p: s, from: s, imp: { x: s.vx * 40, y: 60, z: s.vz * 40 } });
    }
    if (c.alive && (s.y < -12 || !Number.isFinite(s.x + s.y + s.z))) {
      if (!Number.isFinite(s.x + s.y + s.z)) { s.x = s.y = s.z = s.vx = s.vy = s.vz = 0; }
      if (c instanceof PlayerChar) c.s.protect = 0;
      const h = { by: c.id, w: W_FALL, head: false, p: s, from: s, imp };
      if (this.game.phase === "over") this.remove(c); else this.damage(c, 1e6, h);
    }
  }

  // ---------------------------------------------------------------- bullets

  /** Flies one bullet for `dt` while the characters move from their positions at tick t0 to t1. Returns false when it is spent. */
  private flyOne(l: LiveBullet, dt: number, t0: number, t1: number): boolean {
    const { b } = l, end = flyBullet(b, dt);
    if (b.age > BULLET_LIFE || end.y < -5) return false;
    const w = traceWorld(this.sim, b, end);
    let best: Char | null = null, bt = w ? w.t : Infinity, head = false;
    for (const c of this.chars.values()) {
      if (c.id === l.owner || (this.mode === "zombies" && c.kind === 0)) continue;
      const c1 = c.at(t1);
      if (!c1) continue;
      // Cheap reject before the exact test.
      const R = 2 * c.scale + Math.hypot(end.x - b.x, end.y - b.y, end.z - b.z);
      if (Math.abs(c1.x - b.x) > R || Math.abs(c1.z - b.z) > R) continue;
      const c0 = c.at(t0);
      if (!c0) continue;
      const h = traceChar(b, end, c0, c1, c.scale);
      if (h && h.t < bt) { bt = h.t; best = c; head = h.head; }
    }
    if (best) {
      const p = { x: b.x + (end.x - b.x) * bt, y: b.y + (end.y - b.y) * bt, z: b.z + (end.z - b.z) * bt };
      const m = WEAPONS[b.w].mass, imp = { x: b.vx * m, y: b.vy * m, z: b.vz * m };
      if (!(best instanceof PlayerChar && best.s.protect > 0) && this.game.phase !== "over") this.knock(best, imp.x, imp.y, imp.z);
      const o = this.chars.get(l.owner)?.s;
      this.damage(best, bulletDamage(b, head), { by: l.owner, w: b.w, head, p, from: o ? { x: o.x, y: o.y + 1, z: o.z } : p, imp });
      return false;
    }
    if (w) {
      const prop = this.byCollider.get(w.collider.handle);
      const vx = b.vx, vy = b.vy, vz = b.vz, m = WEAPONS[b.w].mass, dmg = bulletDamage(b, false);
      const flew = ricochet(b, w);
      if (prop) {
        // What the bullet lost, the prop gains.
        const k = flew ? 1 : 0;
        prop.body.applyImpulseAtPoint({ x: (vx - b.vx * k) * m, y: (vy - b.vy * k) * m, z: (vz - b.vz * k) * m }, w.p, true);
        this.damageProp(prop, dmg, l.owner, 0);
      }
      return flew;
    }
    b.x = end.x; b.y = end.y; b.z = end.z;
    return true;
  }

  private stepBullets() {
    const now = this.tick;
    this.bullets = this.bullets.filter((l) => this.flyOne(l, DT, now - 1, now));
    // New shots: the shooter saw the others as they were at `view`. Replay the flight from then until now
    // against those recorded positions, so that a shot that hit on their screen hits here.
    for (const { shot, owner, view } of this.shots) {
      const v = Math.max(now - MAX_REWIND_TICKS, Math.min(now, view));
      for (const dir of shot.dirs) {
        const l = { b: newBullet(shot.w, shot.o, dir), owner };
        let ok = true;
        for (let t = v; t < now - 1e-6 && ok; ) {
          const n = Math.min(now, t + 1);
          ok = this.flyOne(l, (n - t) * DT, t, n);
          t = n;
        }
        if (ok) this.bullets.push(l);
      }
    }
    this.shots.length = 0;
  }

  // ---------------------------------------------------------------- the tick

  env(id: number): MoveEnv {
    return { sim: this.sim, selfId: id, blockers: this.blockers, dyn: (h) => this.byCollider.get(h)?.dyn };
  }

  private runCmd(m: Member, c: PlayerChar, cmd: Cmd) {
    c.yaw = cmd.yaw; c.pitch = cmd.pitch; c.buttons = cmd.buttons;
    const r = stepPlayer(c.s, cmd, this.env(c.id));
    if (r.shot) {
      const s = r.shot;
      c.firedAt = this.tick;
      this.shots.push({ shot: s, owner: c.id, view: cmd.viewTick });
      this.emit({ k: "shot", id: c.id, w: s.w, o: t3(s.o), yaw: s.yaw, pitch: s.pitch, spread: s.spread, seed: s.seed }, 0, c.id);
    }
    if (r.threw) this.throwGrenade(c);
    this.afterMove(c, r.move);
  }

  private stepMember(m: Member) {
    m.credits = Math.min(CREDIT_MAX, m.credits + 1);
    m.minQueue = Math.min(m.minQueue, m.queue.length);
    let n = m.queue.length > 6 ? 2 : 1;
    if (this.tick % 60 === m.client.id % 60) { // a queue that never empties is pure latency: work it off
      if (m.minQueue > 1) n = 2;
      m.minQueue = m.queue.length;
    }
    while (n-- > 0 && m.queue.length && m.credits >= 1) {
      const cmd = m.queue.shift()!;
      m.credits--; m.seq = cmd.seq; m.lastCmdTick = this.tick;
      if (m.char) this.runCmd(m, m.char, cmd);
    }
    if (m.char && this.tick - m.lastCmdTick > 30) // tab in the background or cable pulled: physics still applies
      this.runCmd(m, m.char, { seq: 0, buttons: 0, slot: 0, yaw: m.char.yaw, pitch: m.char.pitch, viewTick: this.tick });
    m.char?.sync();
  }

  private stepPickups() {
    for (let i = 0; i < this.map.pickups.length; i++) {
      const p = this.map.pickups[i];
      if (!this.pickups[i]) {
        if (this.tick >= this.pickupAt[i]) { this.pickups[i] = true; this.emit({ k: "pickup", i, on: true, by: 0 }); }
        continue;
      }
      for (const m of this.members.values()) {
        const s = m.char?.s;
        if (!s || Math.hypot(s.x - p.pos.x, s.z - p.pos.z) > 1.1 || Math.abs(s.y - p.pos.y) > 1.2) continue;
        if (p.type === "health") { if (s.hp >= MAX_HP) continue; m.char!.hp = s.hp = Math.min(MAX_HP, s.hp + 50); }
        else { if (s.grenades >= MAX_GRENADES) continue; s.grenades = MAX_GRENADES; }
        this.pickups[i] = false; this.pickupAt[i] = this.tick + sec(p.respawn);
        this.emit({ k: "pickup", i, on: false, by: m.client.id });
        break;
      }
    }
  }

  private stepRules() {
    const g = this.game;
    if (g.phase === "over") { if (this.tick >= g.endsAt) this.reset(); return; }
    if (this.horde) {
      this.horde.rules();
      if (g.phase === "playing" && this.members.size && ![...this.members.values()].some((m) => m.char)) { g.bestWave = Math.max(g.bestWave, g.wave); this.finish("Zombies"); }
      return;
    }
    for (const m of this.members.values()) if (!m.char && m.respawnAt && this.tick >= m.respawnAt) this.spawn(m);
    if (this.tick >= g.endsAt) {
      const top = [...this.members.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      const draw = top.length > 1 && top[0].kills === top[1].kills && top[0].deaths === top[1].deaths;
      this.finish(!top.length || draw ? "Nobody" : top[0].client.name);
    }
  }

  step() {
    this.tick++;
    this.blockers = [...this.chars.values()].map((c) => c.blocker);
    for (const m of this.members.values()) this.stepMember(m);
    this.horde?.step();
    this.sim.world.step();
    for (const c of this.chars.values()) c.record(this.tick);
    this.stepBullets();
    this.stepProps();
    if (this.booms.length) {
      const due = this.booms.filter((b) => b.at <= this.tick);
      this.booms = this.booms.filter((b) => b.at > this.tick);
      for (const b of due) this.explode(b.p, b.by);
    }
    this.stepPickups();
    this.stepRules();
    this.flush();
  }

  // ---------------------------------------------------------------- output

  private flags(c: Char): number {
    let f = c.s.grounded ? CF.Grounded : 0;
    if (c instanceof PlayerChar) {
      const s = c.s, b = c.buttons;
      if (this.tick - c.firedAt < 12) f |= CF.Firing;
      if (s.reload > 0) f |= CF.Reloading;
      if (b & Btn.Aim && s.reload <= 0) f |= CF.Aiming;
      if (b & Btn.Sprint && b & Btn.Fwd && !(b & (Btn.Aim | Btn.Fire))) f |= CF.Sprinting;
      if (s.protect > 0) f |= CF.Protected;
    } else if (c instanceof ZombieChar) {
      if (c.mode === "rise") f |= CF.Rising;
      if (c.mode === "windup") f |= CF.Attacking;
    }
    return f;
  }

  private flush() {
    if (this.events.length) {
      const ev = this.events, addressed = ev.some((a) => a.to || a.not);
      const all = addressed ? "" : JSON.stringify({ t: "ev", tick: this.tick, e: ev.map((a) => a.e) });
      for (const m of this.members.values()) {
        if (all) { m.client.sendText(all); continue; }
        const e = ev.filter((a) => (!a.to || a.to === m.client.id) && a.not !== m.client.id).map((a) => a.e);
        if (e.length) m.client.send({ t: "ev", tick: this.tick, e });
      }
      this.events = [];
    }
    if (this.gameDirty) { this.gameDirty = false; this.broadcast(JSON.stringify({ t: "game", game: this.game })); }
    if (this.rosterDirty || this.tick % TICK_RATE === 0) { this.rosterDirty = false; this.broadcast(JSON.stringify({ t: "roster", roster: this.roster() })); }
    if (this.tick % SNAPSHOT_EVERY) return;
    const chars: CharSnap[] = [], props: PropSnap[] = [];
    for (const c of this.chars.values()) {
      const s = c.s;
      chars.push({
        id: c.id, kind: c.kind, flags: this.flags(c), weapon: c instanceof PlayerChar ? c.s.weapon : 0,
        hp: c.hp / (c instanceof ZombieChar ? c.maxHp : MAX_HP), x: s.x, y: s.y, z: s.z, yaw: c.yaw, pitch: c.pitch,
      });
    }
    for (const p of this.props.values()) {
      const t = p.body.translation(), q = p.body.rotation(), v = p.body.linvel();
      props.push({ id: p.id, kind: p.kind, x: t.x, y: t.y, z: t.z, q, vx: v.x, vy: v.y, vz: v.z });
    }
    this.horde?.snapshot(props);
    const shared = encodeShared(chars, props);
    for (const m of this.members.values()) m.client.sendSnap(encodeSnapshot(this.tick, m.seq, m.char?.s ?? null, shared));
  }

  /** Shared with the zombie code. */
  tempId() { if (this.nextTempProp > 60000) this.nextTempProp = 1000; return this.nextTempProp++; }
  sight(a: V3, b: V3) { return this.clear(a, b); }
  players(): PlayerChar[] { const out: PlayerChar[] = []; for (const m of this.members.values()) if (m.char) out.push(m.char); return out; }
  heal() { for (const c of this.players()) { c.hp = c.s.hp = MAX_HP; c.s.grenades = Math.min(MAX_GRENADES, c.s.grenades + 1); } }
}
export { CHAR_HEIGHT };
