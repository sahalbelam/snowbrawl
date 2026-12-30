// The seams between the client modules. Rendering and audio know nothing about the network;
// the engine knows nothing about three.js; the React UI only sees the HUD store.
import type { GameEvent, GameInfo, Mode, Quat, RoomInfo, RosterEntry, V3 } from "../shared/types";
import type { MapId } from "../shared/map";
import type { Shot } from "../shared/player";

export interface Settings { sensitivity: number; fov: number; volume: number; quality: "low" | "medium" | "high"; name: string; color: string; map: MapId }

/** Another character this frame, already interpolated. Feet position. */
export interface CharView {
  id: number; kind: number; flags: number; weapon: number; hp: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number; yaw: number; pitch: number;
  color: string; name: string;
  label: boolean; // draw the name tag (teammates; in FFA only while under the crosshair)
}
export interface PropView { id: number; kind: number; x: number; y: number; z: number; q: Quat }

export interface FrameView {
  dt: number; // s since the previous frame
  time: number; // s, monotonic
  cam: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };
  /** First person state, or null while dead / spectating (no weapon model is drawn). */
  me: null | {
    weapon: number; aim: number; // 0..1 smoothed zoom
    switching: number; // 0..1, 1 = just started switching
    reload: number; // 0..1 progress, 0 = not reloading
    speed: number; grounded: boolean; sprint: boolean; vy: number;
    lookDx: number; lookDy: number; // rad turned this frame, for weapon sway
  };
  chars: CharView[]; // excludes the local player while alive
  props: PropView[];
  pickups: boolean[]; // same order as the map's pickups
}

/** Implemented by game/client/render/index.ts as `class GameRenderer implements IRenderer`; constructor(canvas, settings). */
export interface IRenderer {
  /** Load an arena (does nothing if it is already shown). Clears characters, props and effects. */
  setMap(id: MapId): void;
  /** Draws one frame. Also steps effects, debris physics, snowfall, camera shake. */
  frame(v: FrameView): void;
  applySettings(s: Settings): void;
  /** A shot by anyone, simulated visually with shared/ballistics (tracers, sparks, ricochets, decals). own = local player: starts at the view model's muzzle. */
  shot(s: Shot, own: boolean, shooterId: number): void;
  explosion(p: V3): void;
  /** Splits the snowman into two physical balls plus chunks, driven by velocity and impulse. */
  death(e: Extract<GameEvent, { k: "death" }>, color: string): void;
  splat(p: V3): void;
  swing(id: number): void;
  landed(speed: number): void; // local player touched down: view dip
  hitPuff(p: V3, head: boolean, dmg: number): void; // snow puff and floating number for the shooter
  /** Forget all characters, props and effects (joining / leaving a room). */
  reset(): void;
  dispose(): void;
}

export type Sfx =
  | "shot0" | "shot1" | "shot2" | "shot3" | "dry" | "reload" | "switch" | "hit" | "headshot" | "kill" | "hurt" | "explosion" | "throw"
  | "jump" | "land" | "step" | "stepIce" | "stepSoft" | "stepHard" | "stepWater" | "pickup" | "zombie" | "swing" | "splat" | "wave" | "waveClear" | "death" | "pad" | "impact" | "win" | "ui";
/** Implemented by game/client/audio.ts as `class GameAudio implements IAudio`. Everything is synthesized, no files. */
export interface IAudio {
  unlock(): void; // call from a user gesture
  setVolume(v: number): void;
  listener(p: V3, yaw: number, pitch: number): void;
  /** Without a position the sound is 2D (own actions, UI). */
  play(s: Sfx, p?: V3, gain?: number): void;
}

/** What the React HUD draws. Kept in game/client/store.ts; replaced (not mutated) only when something changed. */
export interface HudState {
  screen: "connecting" | "lobby" | "game";
  connected: boolean;
  lan: string[]; rooms: RoomInfo[]; error: string;
  map: MapId; // the arena that is loaded
  room: RoomInfo | null; mode: Mode; you: number;
  locked: boolean; // pointer lock active
  alive: boolean; respawnIn: number; spectating: string;
  hp: number; weapon: number; ammo: number[]; reloading: boolean; grenades: number; protect: boolean;
  spread: number; // rad, for the crosshair
  aiming: boolean; scoped: boolean;
  game: GameInfo | null; timeLeft: number; roster: RosterEntry[];
  feed: { id: number; killer: string; killerColor: string; victim: string; victimColor: string; w: number; head: boolean }[];
  chat: { id: number; from: string; color: string; text: string }[];
  banner: { id: number; title: string; sub: string } | null;
  hitmark: { id: number; head: boolean; kill: boolean } | null;
  hurts: { id: number; angle: number }[]; // angle relative to the view, 0 = in front, clockwise
  ping: number; fps: number;
  showScores: boolean;
}
