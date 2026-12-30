// Client-side prediction. The browser runs the very same stepPlayer as the server on its own copy of
// the arena, so input has no perceived latency, and rewinds + replays when the server disagrees.
import { DT } from "../shared/constants";
import type { GameMap } from "../shared/map";
import { MAPS } from "../shared/maps";
import type { Blocker, DynBody, MoveEnv } from "../shared/movement";
import { PLAYER_FIELDS, stepPlayer, type PlayerState, type StepResult } from "../shared/player";
import { KINDS, PropKind, type Cmd, type PropSnap, type V3 } from "../shared/types";
import { PROPS, SimWorld, type RAPIER } from "../shared/world";
import { BODY_R, CHAR_HEIGHT } from "../shared/constants";

export interface StepInput { buttons: number; slot: number; yaw: number; pitch: number }
interface Pending { cmd: Cmd; state: PlayerState } // state AFTER the cmd
interface ClientProp { kind: number; body: RAPIER.RigidBody; handle: number; v: V3 }

const POS_EPS = 1e-3, VEL_EPS = 1e-2, FIELD_EPS = 1e-6;
const SNAP_DISTANCE = 2;
const MAX_FRAME = 0.1; // s of catch-up after a hitch
const MAX_PENDING = 240;
const BLEND = 0.04; // s, exponential: 92% of a correction is gone after 100 ms

export class Predictor {
  state: PlayerState | null = null;
  corrections = 0; // number of times position or velocity had to be fixed
  sim: SimWorld;
  private readonly env: MoveEnv;
  private readonly props = new Map<number, ClientProp>();
  private readonly dyn = new Map<number, DynBody>();
  private pending: Pending[] = []; // [0] may be the already acknowledged step, kept as the reference
  private seq = 0;
  private acc = 0;
  private prev: V3 = { x: 0, y: 0, z: 0 };
  private err: V3 = { x: 0, y: 0, z: 0 };

  constructor(map: GameMap = MAPS.frost) {
    this.sim = new SimWorld(map);
    this.env = { sim: this.sim, selfId: 0, blockers: [], dyn: (h) => this.dyn.get(h) };
  }
  reset(selfId: number) {
    this.env.selfId = selfId; this.env.blockers = [];
    this.state = null; this.pending = []; this.acc = 0; this.seq = 0; this.corrections = 0;
    this.err = { x: 0, y: 0, z: 0 };
    for (const p of this.props.values()) this.sim.removeBody(p.body);
    this.props.clear(); this.dyn.clear();
  }
  setMap(map: GameMap) {
    if (map === this.sim.map) return;
    this.reset(0);
    this.sim.free();
    this.sim = this.env.sim = new SimWorld(map);
  }
  dispose() { this.sim.free(); }

  /** Move the local copies of props and other characters to where they are drawn this frame. */
  setWorld(props: PropSnap[], chars: { id: number; kind: number; x: number; y: number; z: number; vx: number; vy: number; vz: number }[]) {
    const seen = new Set<number>();
    for (const p of props) {
      if (p.kind === PropKind.Grenade || p.kind === PropKind.Snowball) continue;
      seen.add(p.id);
      let c = this.props.get(p.id);
      if (c && c.kind !== p.kind) { this.dropProp(p.id, c); c = undefined; }
      if (!c) {
        const body = this.sim.addProp(p.kind, p, p.q, false), v = { x: 0, y: 0, z: 0 };
        c = { kind: p.kind, body, handle: body.collider(0).handle, v };
        this.props.set(p.id, c);
        this.dyn.set(c.handle, { mass: PROPS[p.kind].mass, velAt: () => v });
      } else { c.body.setTranslation(p, false); c.body.setRotation(p.q, false); }
      c.v.x = p.vx; c.v.y = p.vy; c.v.z = p.vz;
    }
    for (const [id, c] of this.props) if (!seen.has(id)) this.dropProp(id, c);
    this.sim.world.step(); // nothing is dynamic here: this only refreshes the query structures
    this.env.blockers = chars.filter((c) => c.id !== this.env.selfId).map((c): Blocker => {
      const k = KINDS[c.kind];
      return { id: c.id, x: c.x, y: c.y, z: c.z, vx: c.vx, vy: c.vy, vz: c.vz, r: BODY_R * k.scale, h: CHAR_HEIGHT * k.scale, mass: k.mass };
    });
  }
  private dropProp(id: number, c: ClientProp) { this.dyn.delete(c.handle); this.sim.removeBody(c.body); this.props.delete(id); }

  /**
   * Run as many fixed steps as fit into the frame. `input` is called once per step; `onStep` gets the
   * first-time result (never during replays). Returns the new commands to send.
   */
  advance(dt: number, viewTick: number, input: () => StepInput, onStep: (r: StepResult, s: PlayerState, c: Cmd) => void): Cmd[] {
    const k = Math.exp(-dt / BLEND);
    this.err.x *= k; this.err.y *= k; this.err.z *= k;
    const sent: Cmd[] = [];
    if (!this.state) { this.acc = 0; return sent; }
    this.acc = Math.min(this.acc + dt, MAX_FRAME);
    while (this.acc >= DT) {
      this.acc -= DT;
      const i = input(), s = this.state;
      const cmd: Cmd = { seq: ++this.seq, buttons: i.buttons, slot: i.slot, yaw: Math.fround(i.yaw), pitch: Math.fround(i.pitch), viewTick };
      this.prev = { x: s.x, y: s.y, z: s.z };
      const r = stepPlayer(s, cmd, this.env);
      this.pending.push({ cmd, state: { ...s } });
      if (this.pending.length > MAX_PENDING) this.pending.shift();
      sent.push(cmd);
      onStep(r, s, cmd);
    }
    return sent;
  }

  /** Authoritative state after the server processed `ack`. Returns true when the player (re)appeared. */
  onServer(ack: number, server: PlayerState | null): boolean {
    if (!server) { this.state = null; this.pending = []; return false; }
    if (!this.state) {
      this.state = { ...server }; this.pending = []; this.acc = 0;
      this.seq = Math.max(this.seq, ack);
      this.prev = { x: server.x, y: server.y, z: server.z };
      this.err = { x: 0, y: 0, z: 0 };
      return true;
    }
    while (this.pending.length && this.pending[0].cmd.seq < ack) this.pending.shift();
    const ref = this.pending[0]?.cmd.seq === ack ? this.pending[0].state : null;
    if (ref) {
      const moved = Math.hypot(ref.x - server.x, ref.y - server.y, ref.z - server.z) > POS_EPS
        || Math.hypot(ref.vx - server.vx, ref.vy - server.vy, ref.vz - server.vz) > VEL_EPS || ref.grounded !== server.grounded;
      if (!moved) {
        // hp is never touched by stepPlayer, so it can simply be copied everywhere.
        if (ref.hp !== server.hp) { for (const p of this.pending) p.state.hp = server.hp; this.state.hp = server.hp; }
        if (!PLAYER_FIELDS.some((f, i) => i > 6 && Math.abs(ref[f] - server[f]) > FIELD_EPS)) return false;
      } else this.corrections++;
    }
    const before = { x: this.state.x, y: this.state.y, z: this.state.z };
    const s = { ...server };
    if (ref) this.pending[0].state = { ...server };
    for (const p of this.pending) {
      if (p.cmd.seq <= ack) continue;
      stepPlayer(s, p.cmd, this.env);
      p.state = { ...s };
    }
    this.state = s;
    const dx = before.x - s.x, dy = before.y - s.y, dz = before.z - s.z;
    this.prev.x -= dx; this.prev.y -= dy; this.prev.z -= dz;
    this.err.x += dx; this.err.y += dy; this.err.z += dz;
    if (Math.hypot(this.err.x, this.err.y, this.err.z) > SNAP_DISTANCE) { this.err = { x: 0, y: 0, z: 0 }; this.prev = { x: s.x, y: s.y, z: s.z }; }
    return false;
  }

  /** Smooth feet position for the camera. */
  viewPos(): V3 {
    const s = this.state!, a = this.acc / DT;
    return {
      x: this.prev.x + (s.x - this.prev.x) * a + this.err.x,
      y: this.prev.y + (s.y - this.prev.y) * a + this.err.y,
      z: this.prev.z + (s.z - this.prev.z) * a + this.err.z,
    };
  }
}
