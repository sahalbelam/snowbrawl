import { HISTORY_TICKS } from "../shared/constants";
import type { Blocker, CharDims, DynBody, MoveState } from "../shared/movement";
import { newPlayerState, PLAYER_DIMS, type PlayerState } from "../shared/player";
import { CHAR_HEIGHT, BODY_R } from "../shared/constants";
import { KINDS, type Cmd, type PropKind, type ServerMsg, type V3 } from "../shared/types";
import { G, RAPIER, groups, type SimWorld } from "../shared/world";

/** One connected person. The network layer implements the two send functions. */
export interface Client {
  id: number; name: string; color: string; ping: number;
  send(m: ServerMsg): void;
  sendText(json: string): void;
  sendSnap(b: Uint8Array): void;
}

export abstract class Char {
  alive = true;
  hp: number;
  yaw = 0;
  pitch = 0;
  readonly scale: number;
  readonly blocker: Blocker;
  readonly body: RAPIER.RigidBody;
  crushAt = 0; // tick of the last crush damage
  private readonly hist = new Float64Array(HISTORY_TICKS * 3);
  private born = -1; // first tick with recorded history
  private last = -1;

  constructor(readonly id: number, readonly kind: number, readonly s: MoveState, readonly dims: CharDims, private readonly sim: SimWorld) {
    this.scale = KINDS[kind].scale;
    this.hp = KINDS[kind].hp;
    this.blocker = { id, x: s.x, y: s.y, z: s.z, vx: 0, vy: 0, vz: 0, r: dims.r, h: dims.h, mass: dims.mass };
    // Kinematic, so crates and grenades physically bounce off characters.
    this.body = sim.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x, s.y + dims.h / 2, s.z));
    sim.world.createCollider(RAPIER.ColliderDesc.capsule(dims.h / 2 - dims.r, dims.r).setFriction(0.4).setRestitution(0.2)
      .setCollisionGroups(groups(G.Char, G.Prop | G.Grenade)), this.body);
  }
  /** Publish the position after moving, for the other characters and for the rigid bodies. */
  sync() {
    const { s, blocker: b } = this;
    b.x = s.x; b.y = s.y; b.z = s.z; b.vx = s.vx; b.vy = s.vy; b.vz = s.vz;
    this.body.setNextKinematicTranslation({ x: s.x, y: s.y + this.dims.h / 2, z: s.z });
  }
  record(tick: number) {
    if (this.born < 0) this.born = tick;
    this.last = tick;
    const i = (tick % HISTORY_TICKS) * 3;
    this.hist[i] = this.s.x; this.hist[i + 1] = this.s.y; this.hist[i + 2] = this.s.z;
  }
  /** Feet position at a fractional tick, or null if it did not exist then. */
  at(t: number): V3 | null {
    if (this.born < 0 || t < this.born || t < this.last - HISTORY_TICKS + 1) return null;
    t = Math.min(t, this.last);
    const a = Math.floor(t), f = t - a, i = (a % HISTORY_TICKS) * 3, j = (Math.min(a + 1, this.last) % HISTORY_TICKS) * 3, h = this.hist;
    return { x: h[i] + (h[j] - h[i]) * f, y: h[i + 1] + (h[j + 1] - h[i + 1]) * f, z: h[i + 2] + (h[j + 2] - h[i + 2]) * f };
  }
  destroy() { this.alive = false; this.sim.removeBody(this.body); }
}

export class PlayerChar extends Char {
  declare readonly s: PlayerState;
  firedAt = -1e9;
  buttons = 0;
  constructor(id: number, sim: SimWorld, pos: V3, yaw: number, protect: number) {
    const s = newPlayerState();
    s.x = pos.x; s.y = pos.y; s.z = pos.z; s.protect = protect;
    super(id, 0, s, PLAYER_DIMS, sim);
    this.yaw = yaw;
  }
}

export class ZombieChar extends Char {
  mode: "rise" | "chase" | "windup" = "rise";
  until: number; // tick at which the current mode ends
  readyAt = 0; // next attack allowed
  staggerUntil = 0;
  attack: "melee" | "throw" = "melee";
  target = 0;
  wx = 0; wz = 0; // current steering direction
  jump = false;
  detourUntil = 0; dx = 0; dz = 0;
  navOnlyUntil = 0;
  denied = 0; // thinking steps in a row at the end of the path without getting at the target
  px: number; pz: number; checkAt: number; stuck = 0;
  best = Infinity; bestAt: number; // closest it has come to its target, for the relocation safety net
  constructor(id: number, kind: number, sim: SimWorld, pos: V3, tick: number, rise: number, hpScale: number) {
    const k = KINDS[kind];
    super(id, kind, { x: pos.x, y: pos.y, z: pos.z, vx: 0, vy: 0, vz: 0, grounded: 1, air: 0 },
      { r: BODY_R * k.scale, h: CHAR_HEIGHT * k.scale, mass: k.mass }, sim);
    this.maxHp = this.hp = k.hp * hpScale;
    this.until = tick + rise;
    this.px = pos.x; this.pz = pos.z; this.checkAt = tick + rise + 120; this.bestAt = tick + rise;
  }
  readonly maxHp: number;
}

/** Person in a room: their input queue and score. `char` is null while dead. */
export interface Member {
  client: Client;
  char: PlayerChar | null;
  queue: Cmd[];
  seq: number; // last processed
  credits: number; // simulation steps they may still spend
  minQueue: number; // shortest queue in the current window, i.e. avoidable latency
  lastCmdTick: number;
  respawnAt: number; // 0 = not scheduled
  kills: number; deaths: number; score: number;
}

export interface PropEnt {
  id: number; kind: PropKind; body: RAPIER.RigidBody; dyn: DynBody; hp: number;
  spawn: number; // index in PROP_SPAWNS, -1 for grenades
  by: number; byTick: number; // who last disturbed it, for kill credit
  explodeAt: number; // 0 = not armed
}
