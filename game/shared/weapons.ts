import type { V3 } from "./types";

export interface WeaponDef {
  name: string;
  auto: boolean;
  interval: number; // s between shots
  mag: number;
  reload: number; // s
  pellets: number;
  damage: number; // per pellet at muzzle speed; scales with remaining kinetic energy
  headMult: number;
  speed: number; // muzzle velocity m/s
  mass: number; // kg per pellet: impulse on impact and recoil on the shooter = mass * speed
  drag: number; // 1/m, quadratic: a = -drag * |v| * v
  spread: number; // rad, standing still hip fire
  aimSpread: number; // rad while aiming
  moveSpread: number; // rad added at full speed
  bloom: number; // rad added per shot, decays
  maxBloom: number;
  kick: number; // rad the VIEW climbs per shot (applied by the client to its own aim)
  aimFov: number; // vertical fov multiplier while aiming
  scope: boolean;
}
export const WEAPONS: WeaponDef[] = [
  { name: "Frostbite", auto: true, interval: 0.1, mag: 30, reload: 1.9, pellets: 1, damage: 26, headMult: 2.5, speed: 240, mass: 0.05, drag: 0.0012,
    spread: 0.009, aimSpread: 0.002, moveSpread: 0.018, bloom: 0.0035, maxBloom: 0.022, kick: 0.0085, aimFov: 0.7, scope: false },
  { name: "Avalanche", auto: false, interval: 0.8, mag: 6, reload: 2.4, pellets: 9, damage: 14, headMult: 1.6, speed: 150, mass: 0.04, drag: 0.012,
    spread: 0.045, aimSpread: 0.03, moveSpread: 0.01, bloom: 0, maxBloom: 0, kick: 0.045, aimFov: 0.85, scope: false },
  { name: "Icicle", auto: false, interval: 1.25, mag: 5, reload: 2.8, pellets: 1, damage: 90, headMult: 2.2, speed: 420, mass: 0.2, drag: 0.0004,
    spread: 0.05, aimSpread: 0.0003, moveSpread: 0.05, bloom: 0, maxBloom: 0, kick: 0.05, aimFov: 0.25, scope: true },
  { name: "Popper", auto: false, interval: 0.15, mag: 12, reload: 1.2, pellets: 1, damage: 32, headMult: 2.2, speed: 200, mass: 0.05, drag: 0.002,
    spread: 0.006, aimSpread: 0.002, moveSpread: 0.012, bloom: 0.008, maxBloom: 0.03, kick: 0.014, aimFov: 0.8, scope: false },
];
export const SWITCH_TIME = 0.35;

/** Small deterministic RNG (mulberry32): the same seed gives the same pellets on every machine. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function aimDir(yaw: number, pitch: number): V3 {
  const c = Math.cos(pitch);
  return { x: -Math.sin(yaw) * c, y: Math.sin(pitch), z: -Math.cos(yaw) * c };
}

/** Unit directions of every pellet of one shot, uniformly spread in a cone of half-angle `spread`. */
export function shotDirs(weapon: number, yaw: number, pitch: number, spread: number, seed: number): V3[] {
  const r = rng(seed), f = aimDir(yaw, pitch);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw); // right
  const ux = -rz * f.y, uy = rz * f.x - rx * f.z, uz = rx * f.y; // up = right x forward
  const out: V3[] = [];
  for (let i = 0; i < WEAPONS[weapon].pellets; i++) {
    const rad = Math.sqrt(r()) * Math.tan(spread), a = r() * Math.PI * 2;
    const p = Math.cos(a) * rad, q = Math.sin(a) * rad;
    const x = f.x + rx * p + ux * q, y = f.y + uy * q, z = f.z + rz * p + uz * q;
    const l = Math.hypot(x, y, z);
    out.push({ x: x / l, y: y / l, z: z / l });
  }
  return out;
}
