// Ties everything together once per display frame:
// network -> interpolation -> prediction -> renderer, audio and the HUD store.
import { EYE_Y, FFA_RESPAWN, SPRINT_SPEED, TICK_RATE } from "../shared/constants";
import { traceChar, traceWorld } from "../shared/ballistics";
import { MATS, type GameMap, type MapId } from "../shared/map";
import { MAPS } from "../shared/maps";
import { currentSpread, type PlayerState, type StepResult } from "../shared/player";
import { Btn, CF, KINDS, type GameEvent, type GameInfo, type Mode, type PropSnap, type ServerMsg, type T3, type V3 } from "../shared/types";
import { WEAPONS, SWITCH_TIME, aimDir, shotDirs } from "../shared/weapons";
import { PROPS, initPhysics, yawQuat } from "../shared/world";
import { GameAudio } from "./audio";
import type { CharView, FrameView, IAudio, IRenderer, Sfx } from "./contract";
import { Input } from "./input";
import { Interpolator } from "./interp";
import { Net } from "./net";
import { Predictor } from "./prediction";
import { GameRenderer } from "./render";
import { getSettings, onSettings, updateSettings } from "./settings";
import { INITIAL, hud } from "./store";

const ZOMBIE_COLOR = "#8fd16a";
const v3 = (p: T3): V3 => ({ x: p[0], y: p[1], z: p[2] });
const dist = (a: V3, b: V3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Props standing where the map puts them, for the lobby backdrop. */
const idleProps = (m: GameMap): PropSnap[] => m.props.map((p, i) => ({
  id: i, kind: p.kind, x: p.pos.x, y: p.pos.y + PROPS[p.kind].hy, z: p.pos.z, q: yawQuat(p.yaw), vx: 0, vy: 0, vz: 0,
}));

export class Engine {
  readonly input: Input;
  readonly net: Net;
  readonly interp = new Interpolator();
  readonly predictor = new Predictor();
  readonly debug: boolean;
  private readonly renderer: IRenderer;
  private readonly audio: IAudio;
  private readonly canvas: HTMLCanvasElement;
  private readonly off: (() => void)[] = [];
  private raf = 0;
  private last = performance.now();
  private disposed = false;

  private you = 0;
  private mode: Mode = "ffa";
  private inRoom = false;
  private lastRoom = ""; // rejoin after a dropped connection
  private map: GameMap = MAPS.frost;
  private idle = idleProps(MAPS.frost);
  private pickups = MAPS.frost.pickups.map(() => true);
  private events: { tick: number; e: GameEvent }[] = []; // wait until playback reaches their tick
  private chars: CharView[] = [];
  private kinds = new Map<number, number>();
  private nextId = 1;
  private aim = 0;
  private stepDist = 0;
  private strides = new Map<number, { d: number; x: number; z: number; ground: boolean; groan: number }>();
  private diedAt = 0;
  private deathPos: V3 = { x: 0, y: 6, z: 14 };
  private orbit = 0;
  private specId = 0;
  private bannerUntil = 0;
  private hurtTimes: number[] = [];
  private feedTimes: number[] = [];
  private chatTimes: number[] = [];
  private frames = 0;
  private fpsAt = performance.now();

  /** Loads the physics engine first. `host` receives a fresh canvas, so remounting never meets a dead WebGL context. */
  static async create(host: HTMLElement, debug: boolean): Promise<Engine> {
    await initPhysics();
    return new Engine(host, debug);
  }
  private constructor(host: HTMLElement, debug: boolean) {
    this.debug = debug;
    this.canvas = document.createElement("canvas");
    host.appendChild(this.canvas);
    const s = getSettings();
    this.renderer = new GameRenderer(this.canvas, s);
    this.audio = new GameAudio();
    this.audio.setVolume(s.volume);
    this.input = new Input(host, {
      lockChange: (locked) => hud.set({ locked: locked || debug, ...(locked ? {} : { chatOpen: false }) }),
      scores: (showScores) => hud.set({ showScores }),
      chat: () => hud.set({ chatOpen: true }),
      fireClick: () => this.cycleSpectator(),
    }, debug);
    this.input.sensitivity = s.sensitivity;
    this.off.push(onSettings(() => {
      const n = getSettings();
      this.renderer.applySettings(n); this.audio.setVolume(n.volume); this.input.sensitivity = n.sensitivity;
    }));
    const unlock = () => this.audio.unlock();
    for (const t of ["pointerdown", "keydown"]) { document.addEventListener(t, unlock); this.off.push(() => document.removeEventListener(t, unlock)); }
    this.net = new Net({
      open: () => {
        this.hello();
        hud.set({ connected: true, error: "", screen: "lobby" });
        if (this.lastRoom) this.net.send({ t: "join", id: this.lastRoom });
      },
      close: () => { const again = this.inRoom ? this.lastRoom : ""; this.exitRoom(); this.lastRoom = again; hud.set({ connected: false, screen: "connecting", rooms: [] }); },
      message: (m) => this.message(m),
      snapshot: (snap, now) => {
        if (!this.inRoom) return;
        this.interp.push(snap, now);
        const back = this.predictor.onServer(snap.ack, snap.self);
        if (back) this.spawned(snap.self!);
      },
    });
    this.net.connect();
    this.loadMap(s.map);
    hud.set({ ready: true, debug, locked: debug });
    this.raf = requestAnimationFrame(this.frame);
  }
  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.net.dispose(); this.input.dispose(); this.renderer.dispose(); this.audio.setVolume(0); this.predictor.dispose();
    this.canvas.remove();
    hud.set({ ...INITIAL });
  }

  // ---- called by the UI -------------------------------------------------------------------------
  hello() { const s = getSettings(); this.net.send({ t: "hello", name: s.name.trim() || "Player", color: s.color }); }
  /** Lobby: show the arena that is about to be played. */
  previewMap(id: MapId) { if (!this.inRoom) { this.audio.play("ui"); this.loadMap(id); updateSettings({ map: id }); } }
  private loadMap(id: MapId) {
    if (id === this.map.id) return;
    this.map = MAPS[id]; this.idle = idleProps(this.map); this.pickups = this.map.pickups.map(() => true);
    this.predictor.setMap(this.map); this.renderer.setMap(id);
    hud.set({ map: id });
  }
  createRoom(mode: Mode) {
    this.audio.play("ui"); this.hello();
    this.net.send({ t: "create", name: `${getSettings().name.trim() || "Player"}'s ${mode === "ffa" ? "brawl" : "last stand"}`, mode, map: this.map.id });
    this.lock();
  }
  joinRoom(id: string) { this.audio.play("ui"); this.hello(); this.net.send({ t: "join", id }); this.lock(); }
  leaveRoom() { this.lastRoom = ""; this.net.send({ t: "leave" }); this.exitRoom(); hud.set({ screen: this.net.open ? "lobby" : "connecting" }); }
  /** Call from a click. */
  lock() { if (!this.debug) this.input.requestLock(); }
  chat(text: string) {
    const t = text.trim().slice(0, 140);
    if (t) this.net.send({ t: "chat", text: t });
    hud.set({ chatOpen: false });
  }

  // ---- messages ---------------------------------------------------------------------------------
  private message(m: ServerMsg) {
    switch (m.t) {
      case "welcome": hud.set({ lan: m.lan }); break;
      case "rooms": hud.set({ rooms: m.rooms }); break;
      case "joined":
        this.exitRoom();
        this.loadMap(m.room.map);
        this.inRoom = true; this.you = m.you; this.mode = m.room.mode; this.lastRoom = m.room.id; this.pickups = m.pickups;
        this.predictor.reset(m.you);
        this.diedAt = performance.now();
        hud.set({ screen: "game", room: m.room, mode: m.room.mode, you: m.you, game: m.game, roster: m.roster, error: "" });
        break;
      case "left": this.lastRoom = ""; this.exitRoom(); hud.set({ screen: "lobby" }); break;
      case "error":
        if (!this.inRoom) { this.lastRoom = ""; this.input.releaseLock(); }
        hud.set({ error: m.msg });
        break;
      case "roster": hud.set({ roster: m.roster }); break;
      case "game": this.gameInfo(m.game); break;
      case "chat":
        this.chatTimes.push(performance.now());
        hud.set({ chat: [...hud.get().chat, { id: this.nextId++, from: m.from, color: m.color, text: m.text }] });
        break;
      case "ev": for (const e of m.e) { if (this.immediate(e)) this.event(e); else this.events.push({ tick: m.tick, e }); } break;
    }
  }
  private exitRoom() {
    if (this.inRoom) this.input.releaseLock();
    this.inRoom = false; this.events = []; this.chars = []; this.strides.clear(); this.kinds.clear();
    this.interp.reset(); this.predictor.reset(0); this.renderer.reset(); this.pickups = this.map.pickups.map(() => true); this.aim = 0; this.specId = 0;
    this.hurtTimes = []; this.feedTimes = []; this.chatTimes = [];
    hud.set({ room: null, game: null, roster: [], feed: [], chat: [], banner: null, hurts: [], hitmark: null, alive: false, spectating: "", chatOpen: false, showScores: false, scoped: false });
  }
  private gameInfo(g: GameInfo) {
    const old = hud.get().game;
    if (g.phase === "over" && old?.phase !== "over") this.audio.play("win");
    hud.set({ game: g });
  }
  private spawned(s: PlayerState) {
    let best = this.map.playerSpawns[0], bd = Infinity;
    for (const p of [...this.map.playerSpawns, ...this.map.teamSpawns]) { const d = dist(p.pos, s); if (d < bd) { bd = d; best = p; } }
    this.input.yaw = best.yaw; this.input.pitch = 0; this.input.clear(); this.input.weapon = s.weapon;
    this.stepDist = 0; this.hurtTimes = [];
    hud.set({ alive: true, spectating: "", hurts: [] });
  }

  // ---- one-off events ---------------------------------------------------------------------------
  /** Things about ourselves happen now; everything else waits for the interpolated world to catch up. */
  private immediate(e: GameEvent) { return e.k === "hit" || e.k === "hurt" || ((e.k === "death" || e.k === "spawn") && e.id === this.you) || (e.k === "pickup" && e.by === this.you); }
  private who(id: number): { name: string; color: string } {
    const r = hud.get().roster.find((p) => p.id === id);
    if (r) return { name: r.name, color: r.color };
    const k = this.kinds.get(id);
    return { name: k ? KINDS[k].name : "Zombie", color: ZOMBIE_COLOR };
  }
  private event(e: GameEvent) {
    const now = performance.now(), { audio, renderer } = this;
    switch (e.k) {
      case "shot": {
        const o = v3(e.o);
        renderer.shot({ w: e.w, o, yaw: e.yaw, pitch: e.pitch, spread: e.spread, seed: e.seed, dirs: shotDirs(e.w, e.yaw, e.pitch, e.spread, e.seed) }, false, e.id);
        audio.play(("shot" + e.w) as Sfx, o);
        break;
      }
      case "hit":
        renderer.hitPuff(v3(e.p), e.head, e.dmg);
        audio.play(e.kill ? "kill" : e.head ? "headshot" : "hit");
        hud.set({ hitmark: { id: this.nextId++, head: e.head, kill: e.kill } });
        break;
      case "hurt": {
        const c = this.predictor.state ?? this.deathPos, dx = e.from[0] - c.x, dz = e.from[2] - c.z, y = this.input.yaw;
        audio.play("hurt", undefined, clamp(0.4 + e.dmg / 50, 0.4, 1));
        if (Math.hypot(dx, dz) < 0.3) break; // fall damage, own grenade: no direction
        const angle = Math.atan2(dx * Math.cos(y) - dz * Math.sin(y), -dx * Math.sin(y) - dz * Math.cos(y));
        this.hurtTimes.push(now);
        hud.set({ hurts: [...hud.get().hurts, { id: this.nextId++, angle }] });
        break;
      }
      case "death": {
        const victim = this.who(e.id), pos = v3(e.p);
        renderer.death(e, e.kind === 0 ? victim.color : ZOMBIE_COLOR);
        audio.play("death", pos);
        if (e.id === this.you) { this.diedAt = now; this.deathPos = pos; this.orbit = this.input.yaw; this.specId = 0; }
        if (e.kind === 0) {
          const self = e.by === e.id || (!e.by && e.w < 0), killer = self ? { name: "", color: "" } : this.who(e.by);
          this.feedTimes.push(now);
          hud.set({ feed: [...hud.get().feed, { id: this.nextId++, killer: killer.name, killerColor: killer.color, victim: victim.name, victimColor: victim.color, w: e.w, head: e.head }] });
        }
        break;
      }
      case "spawn": if (e.kind > 0) { this.kinds.set(e.id, e.kind); audio.play("zombie", v3(e.p), 0.7); } break;
      case "boom": renderer.explosion(v3(e.p)); audio.play("explosion", v3(e.p)); break;
      case "swing": { renderer.swing(e.id); const c = this.chars.find((x) => x.id === e.id); if (c) audio.play("swing", c); break; }
      case "throw": { const c = this.chars.find((x) => x.id === e.id); if (c && e.id !== this.you) audio.play("throw", c); break; }
      case "splat": renderer.splat(v3(e.p)); audio.play("splat", v3(e.p)); break;
      case "pickup":
        this.pickups = this.pickups.map((o, i) => (i === e.i ? e.on : o));
        if (!e.on) audio.play("pickup", e.by === this.you ? undefined : this.map.pickups[e.i].pos);
        break;
      case "wave": this.banner(`Wave ${e.n}`, `${e.count} zombies incoming`); audio.play("wave"); break;
      case "waveClear": this.banner(`Wave ${e.n} cleared`, "Catch your breath and restock"); audio.play("waveClear"); break;
    }
  }
  private banner(title: string, sub: string) { this.bannerUntil = performance.now() + 3200; hud.set({ banner: { id: this.nextId++, title, sub } }); }

  // ---- local simulation side effects ------------------------------------------------------------
  private onStep = (r: StepResult, s: PlayerState) => {
    const { audio, renderer, input } = this;
    if (r.shot) {
      renderer.shot(r.shot, true, this.you);
      audio.play(("shot" + r.shot.w) as Sfx);
      input.kick(r.shot.w, this.aim > 0.5);
    }
    if (r.dry) audio.play("dry");
    if (r.reloadStart) audio.play("reload");
    if (r.threw) audio.play("throw");
    if (r.jumped) audio.play("jump");
    if (r.move.pad) audio.play("pad");
    if (r.move.landed > 2) { renderer.landed(r.move.landed); audio.play("land", undefined, clamp(r.move.landed / 12, 0.2, 1)); }
    if (s.weapon !== this.stepWeapon) { if (s.switching > 0) audio.play("switch"); this.stepWeapon = s.weapon; }
    if (s.grounded) {
      this.stepDist += Math.hypot(s.vx, s.vz) / TICK_RATE;
      if (this.stepDist > 2.3) { this.stepDist = 0; audio.play(MATS[r.move.ground ?? "snow"].step, undefined, 0.45); }
    }
  };
  private stepWeapon = 0;
  /** Rolling sounds of everyone else, and the odd groan. */
  private remoteSounds(cam: V3, dt: number) {
    const live = new Set<number>();
    for (const c of this.chars) {
      live.add(c.id); this.kinds.set(c.id, c.kind);
      let t = this.strides.get(c.id);
      if (!t) this.strides.set(c.id, (t = { d: 0, x: c.x, z: c.z, ground: true, groan: 1 + Math.random() * 6 }));
      const near = dist(cam, c) < 28, ground = !!(c.flags & CF.Grounded);
      t.d += Math.min(1, Math.hypot(c.x - t.x, c.z - t.z)); t.x = c.x; t.z = c.z;
      if (near && ground && t.d > 2.3) { t.d = 0; this.audio.play(MATS[traceWorld(this.predictor.sim, { x: c.x, y: c.y + 0.5, z: c.z }, { x: c.x, y: c.y - 0.6, z: c.z })?.mat ?? "snow"].step, c, c.kind ? 0.35 : 0.7); }
      if (near && ground && !t.ground) {
        const pad = this.map.pads.some((p) => Math.hypot(c.x - p.pos.x, c.z - p.pos.z) < p.r + 0.5);
        if (!pad) this.audio.play("land", c, 0.4);
      }
      t.ground = ground;
      if (c.kind && (t.groan -= dt) < 0) { t.groan = 4 + Math.random() * 8; if (near) this.audio.play("zombie", c, 0.6); }
    }
    for (const id of this.strides.keys()) if (!live.has(id)) this.strides.delete(id);
  }

  // ---- cameras ----------------------------------------------------------------------------------
  private cycleSpectator() {
    if (!this.inRoom || this.predictor.state || this.mode !== "zombies") return;
    const mates = this.chars.filter((c) => c.kind === 0 && c.id !== this.you);
    if (mates.length) this.specId = mates[(mates.findIndex((c) => c.id === this.specId) + 1) % mates.length].id;
  }
  /** Behind and above `t`, looking at it, pulled in when a wall is in the way. */
  private chase(t: V3, yaw: number, pitch: number, back: number) {
    const d = aimDir(yaw, pitch), from = { x: t.x, y: t.y, z: t.z };
    const to = { x: t.x - d.x * back, y: t.y - d.y * back, z: t.z - d.z * back };
    const h = traceWorld(this.predictor.sim, from, to), k = h ? Math.max(0.05, h.t - 0.3 / back) : 1;
    return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k, yaw, pitch, roll: 0 };
  }
  private deadCamera(now: number): FrameView["cam"] {
    if (this.mode === "zombies" && now - this.diedAt > 2500) {
      let m = this.chars.find((c) => c.id === this.specId && c.kind === 0);
      if (!m) { m = this.chars.find((c) => c.kind === 0 && c.id !== this.you); this.specId = m?.id ?? 0; }
      hud.set({ spectating: m ? m.name : "" });
      if (m) return this.chase({ x: m.x, y: m.y + 1.9, z: m.z }, m.yaw, clamp(m.pitch, -0.9, 0.5) - 0.12, 4);
    } else hud.set({ spectating: "" });
    return this.chase({ x: this.deathPos.x, y: this.deathPos.y + 1.2, z: this.deathPos.z }, this.orbit + (now - this.diedAt) * 0.00025, -0.5, 5.5);
  }
  private labels(cam: FrameView["cam"], alive: boolean) {
    const roster = new Map(hud.get().roster.map((r) => [r.id, r]));
    const d = aimDir(cam.yaw, cam.pitch), end = { x: cam.x + d.x * 90, y: cam.y + d.y * 90, z: cam.z + d.z * 90 };
    let hit: CharView | null = null, bt = Infinity;
    for (const c of this.chars) {
      const r = roster.get(c.id);
      c.color = c.kind ? ZOMBIE_COLOR : (r?.color ?? "#ffffff"); c.name = c.kind ? KINDS[c.kind].name : (r?.name ?? "");
      c.label = this.mode === "zombies" && c.kind === 0;
      if (this.mode !== "ffa" || !alive) continue;
      const h = traceChar(cam, end, c, c, KINDS[c.kind].scale * 1.15);
      if (h && h.t < bt) { bt = h.t; hit = c; }
    }
    if (hit) { const w = traceWorld(this.predictor.sim, cam, end); if (!w || w.t > bt) hit.label = true; }
  }

  // ---- the frame --------------------------------------------------------------------------------
  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now(), dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    const s = getSettings(), { input, interp, predictor } = this;
    let cam: FrameView["cam"], me: FrameView["me"] = null, props: PropSnap[] = this.idle, fov = s.fov;

    if (!this.inRoom || !interp.ready) {
      const a = now * 0.00006; // the arena slowly turns behind the lobby
      this.chars = [];
      const o = this.map.orbit;
      cam = { x: Math.sin(a) * o.r, y: o.y + Math.sin(a * 2.3) * 2, z: Math.cos(a) * o.r, yaw: a, pitch: o.pitch, roll: 0 };
    } else {
      interp.update(now);
      const w = interp.sample();
      props = w.props;
      this.chars = w.chars.filter((c) => c.id !== this.you);
      predictor.setWorld(props, this.chars);
      while (this.events.length && this.events[0].tick <= interp.renderTick) this.event(this.events.shift()!.e);

      input.settle(dt);
      const cmds = predictor.advance(dt, interp.renderTick, () => ({ ...input.step(), yaw: input.yaw, pitch: input.pitch }), this.onStep);
      if (cmds.length) this.net.sendCmds(cmds);

      const st = predictor.state;
      if (st) {
        input.syncWeapon(st.weapon);
        const def = WEAPONS[st.weapon], aiming = !!(st.held & Btn.Aim) && st.reload <= 0 && st.switching <= 0;
        this.aim += ((aiming ? 1 : 0) - this.aim) * (1 - Math.exp(-dt * 18));
        if (this.aim < 0.001) this.aim = 0; else if (this.aim > 0.999) this.aim = 1;
        const mult = 1 + (def.aimFov - 1) * this.aim;
        fov = s.fov * mult;
        const half = Math.PI / 360;
        input.zoom = Math.tan(fov * half) / Math.tan(s.fov * half); // same hand motion = same distance on screen
        const p = predictor.viewPos(), look = input.takeLook();
        const speed = Math.hypot(st.vx, st.vz);
        cam = { x: p.x, y: p.y + EYE_Y, z: p.z, yaw: input.yaw, pitch: input.pitch, roll: 0 };
        me = {
          weapon: st.weapon, aim: this.aim, switching: clamp(st.switching / SWITCH_TIME, 0, 1), reload: st.reload > 0 ? 1 - st.reload / def.reload : 0,
          speed, grounded: !!st.grounded, sprint: speed > SPRINT_SPEED * 0.85, vy: st.vy, lookDx: look.x, lookDy: look.y,
        };
        hud.set({
          alive: true, hp: Math.ceil(st.hp), weapon: st.weapon, ammo: [st.ammo0, st.ammo1, st.ammo2, st.ammo3], reloading: st.reload > 0,
          grenades: st.grenades, protect: st.protect > 0, spread: Math.round(currentSpread(st, aiming) * 2500) / 2500, aiming, scoped: def.scope && this.aim > 0.8,
        });
      } else {
        input.takeLook(); this.aim = 0; input.zoom = 1;
        cam = this.deadCamera(now);
        hud.set({ alive: false, hp: 0, scoped: false, aiming: false, respawnIn: this.mode === "ffa" ? Math.max(0, Math.ceil(FFA_RESPAWN - (now - this.diedAt) / 1000)) : 0 });
      }
      this.labels(cam, !!st);
      this.remoteSounds(cam, dt);
      const g = hud.get().game;
      hud.set({ timeLeft: g?.endsAt ? Math.max(0, Math.ceil((g.endsAt - interp.serverTick(now)) / TICK_RATE)) : 0 });
    }

    this.expire(now);
    this.audio.listener(cam, cam.yaw, cam.pitch);
    this.renderer.frame({ dt, time: now / 1000, cam, me, chars: this.chars, props, pickups: this.pickups });
    this.frames++;
    if (now - this.fpsAt > 500) { hud.set({ fps: Math.round((this.frames * 1000) / (now - this.fpsAt)), ping: Math.round(this.net.rtt) }); this.frames = 0; this.fpsAt = now; }
    hud.set({ fov: Math.round(fov * 10) / 10 });
  };
  private expire(now: number) {
    const h = hud.get();
    if (h.banner && now > this.bannerUntil) hud.set({ banner: null });
    const old = (t: number[], ms: number, max: number) => { let n = 0; while (t.length && (now - t[0] > ms || t.length > max)) { t.shift(); n++; } return n; };
    const a = old(this.hurtTimes, 1100, 8), b = old(this.feedTimes, 7000, 5), c = old(this.chatTimes, 14000, 7);
    if (a) hud.set({ hurts: h.hurts.slice(a) });
    if (b) hud.set({ feed: h.feed.slice(b) });
    if (c) hud.set({ chat: h.chat.slice(c) });
  }
}
