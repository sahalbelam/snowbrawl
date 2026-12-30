// Everything one player does in one tick: movement plus weapon handling. Pure with respect to
// (state, cmd, env), so the client can replay unacknowledged commands on top of a server state.
import {
  AIM_SPEED, BODY_R, CHAR_HEIGHT, DT, EYE_Y, MAX_GRENADES, PLAYER_MASS, SPRINT_SPEED, WALK_SPEED,
} from "./constants";
import { moveCharacter, type CharDims, type MoveEnv, type MoveResult } from "./movement";
import { Btn, type Cmd, type V3 } from "./types";
import { SWITCH_TIME, WEAPONS, shotDirs } from "./weapons";

/** All numbers, so that a snapshot can carry the exact state (see PLAYER_FIELDS). Times are in seconds. */
export interface PlayerState {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: number; air: number;
  weapon: number; ammo0: number; ammo1: number; ammo2: number; ammo3: number;
  cooldown: number; // until the next shot
  reload: number; // time left, 0 = not reloading
  switching: number; // time left until the drawn weapon is ready
  bloom: number;
  held: number; // buttons held on the previous step (edge detection)
  shots: number; // total shots fired, seeds the spread
  grenades: number;
  hp: number; // changed only by the server
  protect: number; // spawn protection time left; ends on the first shot
}
export const PLAYER_FIELDS = [
  "x", "y", "z", "vx", "vy", "vz", "grounded", "air", "weapon", "ammo0", "ammo1", "ammo2", "ammo3", "cooldown", "reload",
  "switching", "bloom", "held", "shots", "grenades", "hp", "protect",
] as const satisfies readonly (keyof PlayerState)[];

export const PLAYER_DIMS: CharDims = { r: BODY_R, h: CHAR_HEIGHT, mass: PLAYER_MASS };
export const ammoKey = (w: number) => ("ammo" + w) as "ammo0" | "ammo1" | "ammo2" | "ammo3";

export function newPlayerState(): PlayerState {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: 0, air: 0, weapon: 0,
    ammo0: WEAPONS[0].mag, ammo1: WEAPONS[1].mag, ammo2: WEAPONS[2].mag, ammo3: WEAPONS[3].mag,
    cooldown: 0, reload: 0, switching: 0, bloom: 0, held: 0, shots: 0, grenades: 2, hp: 100, protect: 0,
  };
}

export interface Shot { w: number; o: V3; yaw: number; pitch: number; spread: number; seed: number; dirs: V3[] }
export interface StepResult {
  move: MoveResult;
  shot: Shot | null;
  threw: boolean; // server spawns the grenade
  jumped: boolean;
  dry: boolean; // trigger pulled on an empty magazine
  reloadStart: boolean;
}

export function currentSpread(s: PlayerState, aiming: boolean): number {
  const w = WEAPONS[s.weapon], sp = Math.min(1, Math.hypot(s.vx, s.vz) / SPRINT_SPEED);
  return (aiming ? w.aimSpread : w.spread) + w.moveSpread * sp * (aiming ? 0.35 : 1) + (s.grounded ? 0 : w.moveSpread * 0.8) + s.bloom;
}

export function stepPlayer(s: PlayerState, c: Cmd, env: MoveEnv): StepResult {
  const b = c.buttons, pressed = b & ~s.held;
  const w0 = WEAPONS[s.weapon];
  const aiming = !!(b & Btn.Aim) && s.reload <= 0 && s.switching <= 0;
  const firing = !!(b & Btn.Fire);

  // Movement
  const f = (b & Btn.Fwd ? 1 : 0) - (b & Btn.Back ? 1 : 0), r = (b & Btn.Right ? 1 : 0) - (b & Btn.Left ? 1 : 0);
  const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw);
  let wx = -sn * f + cs * r, wz = -cs * f - sn * r;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  const sprint = !!(b & Btn.Sprint) && f > 0 && !firing && !aiming;
  const speed = wl === 0 ? 0 : aiming ? AIM_SPEED : sprint ? SPRINT_SPEED : WALK_SPEED;
  const wasUp = s.vy;
  const jump = !!(pressed & Btn.Jump);
  const move = moveCharacter(s, wx, wz, speed, jump, PLAYER_DIMS, env, DT);
  const res: StepResult = { move, shot: null, threw: false, jumped: jump && s.vy > wasUp + 3, dry: false, reloadStart: false };

  // Weapon timers
  s.cooldown = Math.max(0, s.cooldown - DT);
  s.switching = Math.max(0, s.switching - DT);
  s.protect = Math.max(0, s.protect - DT);
  s.bloom = Math.max(0, s.bloom - w0.maxBloom * 3.2 * DT);
  if (s.reload > 0) {
    s.reload = Math.max(0, s.reload - DT);
    if (s.reload === 0) s[ammoKey(s.weapon)] = w0.mag;
  }
  if (c.slot >= 1 && c.slot <= WEAPONS.length && c.slot - 1 !== s.weapon) {
    s.weapon = c.slot - 1; s.switching = SWITCH_TIME; s.reload = 0; s.bloom = 0; s.cooldown = 0;
  }
  const w = WEAPONS[s.weapon], ak = ammoKey(s.weapon);
  const startReload = () => { if (s.reload <= 0 && s[ak] < w.mag && s.switching <= 0) { s.reload = w.reload; res.reloadStart = true; } };
  if (pressed & Btn.Reload) startReload();

  if (pressed & Btn.Grenade && s.grenades > 0 && s.switching <= 0) {
    s.grenades--; s.protect = 0; res.threw = true;
    s.reload = 0; s.switching = Math.max(s.switching, 0.3);
  }

  const trigger = w.auto ? firing : !!(pressed & Btn.Fire);
  if (trigger && s.cooldown <= 1e-9 && s.switching <= 0 && s.reload <= 0) {
    if (s[ak] <= 0) { res.dry = !!(pressed & Btn.Fire); startReload(); }
    else {
      s[ak]--; s.shots++; s.cooldown = w.interval; s.protect = 0;
      const spread = currentSpread(s, aiming), seed = (s.shots * 7919 + env.selfId * 104729) >>> 0;
      const dirs = shotDirs(s.weapon, c.yaw, c.pitch, spread, seed);
      res.shot = { w: s.weapon, o: { x: s.x, y: s.y + EYE_Y, z: s.z }, yaw: c.yaw, pitch: c.pitch, spread, seed, dirs };
      s.bloom = Math.min(w.maxBloom, s.bloom + w.bloom);
      const k = (w.mass * w.speed * w.pellets) / PLAYER_MASS, cp = Math.cos(c.pitch); // recoil: equal and opposite momentum
      s.vx += sn * cp * k; s.vz += cs * cp * k;
      if (!s.grounded) s.vy -= Math.sin(c.pitch) * k;
      if (s[ak] === 0) startReload();
    }
  }
  s.held = b;
  return res;
}
export { MAX_GRENADES };
