import type { MapId } from "./map";

export type V3 = { x: number; y: number; z: number };
export type Quat = { x: number; y: number; z: number; w: number };
export type Mode = "ffa" | "zombies";

/** Characters. kind 0 is a player, the rest are zombies. All are two spheres. */
export const enum Kind { Player = 0, Walker = 1, Runner = 2, Brute = 3, Thrower = 4 }
export interface KindDef { name: string; scale: number; mass: number; hp: number; speed: number; damage: number; score: number }
export const KINDS: Record<number, KindDef> = {
  0: { name: "Player", scale: 1, mass: 80, hp: 100, speed: 6.4, damage: 0, score: 100 },
  1: { name: "Walker", scale: 1, mass: 80, hp: 100, speed: 3.3, damage: 18, score: 10 },
  2: { name: "Runner", scale: 0.85, mass: 50, hp: 65, speed: 6.2, damage: 12, score: 15 },
  3: { name: "Brute", scale: 1.5, mass: 270, hp: 650, speed: 2.7, damage: 42, score: 60 },
  4: { name: "Thrower", scale: 1.05, mass: 90, hp: 120, speed: 3.0, damage: 20, score: 25 },
};

/** Input button bits */
export const enum Btn {
  Fwd = 1, Back = 2, Left = 4, Right = 8, Jump = 16, Sprint = 32, Fire = 64, Aim = 128, Reload = 256, Grenade = 512,
}

/** One simulation step of input. yaw/pitch are Math.fround()ed by the client BEFORE it predicts. */
export interface Cmd {
  seq: number; // 1,2,3... one per client sim tick
  buttons: number;
  slot: number; // 0 = keep, 1..4 = switch to weapon slot-1
  yaw: number; // 0 looks along -Z, positive turns left (three.js YXZ camera convention)
  pitch: number; // positive looks up
  viewTick: number; // fractional server tick at which the client was rendering OTHER characters
}

/** Character flags in snapshots */
export const enum CF { Grounded = 1, Firing = 2, Reloading = 4, Sprinting = 8, Aiming = 16, Protected = 32, Rising = 64, Attacking = 128 }

/** Dynamic rigid bodies. Grenade and Snowball exist only while in flight. */
export const enum PropKind { Crate = 0, SmallCrate = 1, MetalCrate = 2, Barrel = 3, IceBall = 4, Grenade = 5, Snowball = 6 }

export interface CharSnap {
  id: number; kind: number; flags: number; weapon: number;
  hp: number; // 0..1 fraction
  x: number; y: number; z: number; // feet
  yaw: number; pitch: number;
}
export interface PropSnap { id: number; kind: number; x: number; y: number; z: number; q: Quat; vx: number; vy: number; vz: number }

export interface Snapshot {
  tick: number;
  ack: number; // last processed Cmd.seq of the receiving player
  self: import("./player").PlayerState | null; // null while dead
  chars: CharSnap[]; // every living character INCLUDING the receiver
  props: PropSnap[]; // every existing dynamic body; an id that is missing has been removed
}

export interface RosterEntry {
  id: number; name: string; color: string; kills: number; deaths: number; score: number; ping: number; alive: boolean;
}
export type Phase = "playing" | "break" | "over"; // break = pause between waves
export interface GameInfo {
  mode: Mode; phase: Phase; wave: number; zombiesLeft: number;
  endsAt: number; // server tick at which the phase (or match) ends, 0 = no timer
  winner: string; // "" unless phase is over
  bestWave: number;
}
export interface RoomInfo { id: string; name: string; mode: Mode; map: MapId; players: number; max: number; wave: number }

/** Things that happen once. tuples are [x,y,z]. */
export type T3 = [number, number, number];
export type GameEvent =
  /** Someone else fired. Rebuild the pellets with shotDirs(w, yaw, pitch, spread, seed). Never sent to the shooter. */
  | { k: "shot"; id: number; w: number; o: T3; yaw: number; pitch: number; spread: number; seed: number }
  /** Only to the shooter: confirmed hit. */
  | { k: "hit"; id: number; head: boolean; dmg: number; kill: boolean; p: T3 }
  /** Only to the victim. from = position the damage came from. */
  | { k: "hurt"; dmg: number; from: T3 }
  /** w: weapon index, or -1 explosion, -2 fall, -3 zombie, -4 crushed. v = velocity, i = impulse (N*s) of the final blow. */
  | { k: "death"; id: number; kind: number; by: number; w: number; head: boolean; p: T3; v: T3; i: T3; yaw: number }
  | { k: "spawn"; id: number; kind: number; p: T3 }
  | { k: "boom"; p: T3; r: number }
  | { k: "swing"; id: number } // zombie melee
  | { k: "throw"; id: number }
  | { k: "splat"; p: T3 } // thrower snowball broke
  | { k: "pickup"; i: number; on: boolean; by: number }
  | { k: "wave"; n: number; count: number }
  | { k: "waveClear"; n: number };

export type ClientMsg =
  | { t: "hello"; name: string; color: string }
  | { t: "create"; name: string; mode: Mode; map: MapId }
  | { t: "join"; id: string }
  | { t: "leave" }
  | { t: "chat"; text: string }
  | { t: "ping"; c: number; rtt: number };
export type ServerMsg =
  | { t: "welcome"; id: number; lan: string[] }
  | { t: "rooms"; rooms: RoomInfo[] } // pushed to everyone who is not in a room, on connect and on change
  | { t: "joined"; room: RoomInfo; you: number; tick: number; game: GameInfo; roster: RosterEntry[]; pickups: boolean[] }
  | { t: "left" }
  | { t: "ev"; tick: number; e: GameEvent[] }
  | { t: "roster"; roster: RosterEntry[] } // on change and once per second
  | { t: "game"; game: GameInfo }
  | { t: "chat"; from: string; color: string; text: string }
  | { t: "pong"; c: number; tick: number }
  | { t: "error"; msg: string };
