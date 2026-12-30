// Bullets are simulated projectiles: gravity, quadratic drag, swept collision, ricochet.
// The server uses this for damage and the client for tracers, so both see the same flight.
import { BODY_R, BODY_Y, GRAVITY, HEAD_R, HEAD_Y } from "./constants";
import { MATS, type Mat } from "./map";
import type { V3 } from "./types";
import { WEAPONS } from "./weapons";
import { BULLET, RAPIER, type SimWorld } from "./world";

export interface Bullet { w: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; bounces: number }
export const BULLET_LIFE = 2; // s
export const MAX_BOUNCES = 2;

export function newBullet(w: number, o: V3, dir: V3): Bullet {
  const s = WEAPONS[w].speed;
  return { w, x: o.x, y: o.y, z: o.z, vx: dir.x * s, vy: dir.y * s, vz: dir.z * s, age: 0, bounces: 0 };
}

/** Integrates velocity and returns the end point of this step WITHOUT moving the bullet. Trace b -> end, then set the position. */
export function flyBullet(b: Bullet, dt: number): V3 {
  const k = WEAPONS[b.w].drag * Math.hypot(b.vx, b.vy, b.vz);
  const vx = b.vx - k * b.vx * dt, vy = b.vy - (k * b.vy + GRAVITY) * dt, vz = b.vz - k * b.vz * dt;
  const end = { x: b.x + (b.vx + vx) * 0.5 * dt, y: b.y + (b.vy + vy) * 0.5 * dt, z: b.z + (b.vz + vz) * 0.5 * dt };
  b.vx = vx; b.vy = vy; b.vz = vz; b.age += dt;
  return end;
}

export interface WorldHit { t: number; p: V3; n: V3; mat: Mat; collider: RAPIER.Collider }
/** First arena/prop surface on the segment a -> b; t is 0..1 along it. */
export function traceWorld(sim: SimWorld, a: V3, b: V3): WorldHit | null {
  const d = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
  const h = sim.world.castRayAndGetNormal(new RAPIER.Ray(a, d), 1, true, undefined, BULLET);
  let t = h ? h.timeOfImpact : Infinity, best: WorldHit | null = null;
  // Rapier's cylinder ray cast misses about one ray in several thousand: check those exactly.
  for (const c of sim.cylinders) {
    const k = segCylinder(a.x - c.x, a.y - c.y, a.z - c.z, d.x, d.y, d.z, c.r, c.hh);
    if (k >= t - 1e-5) continue;
    t = k;
    const p = { x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t }, side = c.hh - Math.abs(p.y - c.y) > 1e-4;
    best = { t, p, n: side ? { x: (p.x - c.x) / c.r, y: 0, z: (p.z - c.z) / c.r } : { x: 0, y: Math.sign(p.y - c.y), z: 0 }, mat: c.mat, collider: c.collider };
  }
  if (best) return best;
  return h && { t, p: { x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t }, n: h.normal, mat: sim.matOf(h.collider.handle), collider: h.collider };
}

/** Where a segment enters an upright cylinder at the origin, 0..1, or Infinity. A start inside is left to Rapier. */
function segCylinder(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, r: number, hh: number): number {
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - r * r;
  if (c > 0 && b >= 0) return Infinity; // moving away from the axis
  let t0 = -Infinity, t1 = Infinity;
  if (a > 1e-12) {
    const disc = b * b - a * c;
    if (disc < 0) return Infinity;
    const q = Math.sqrt(disc);
    t0 = (-b - q) / a; t1 = (-b + q) / a;
  } else if (c > 0) return Infinity;
  if (Math.abs(dy) > 1e-12) {
    const u = (-hh - oy) / dy, w = (hh - oy) / dy;
    t0 = Math.max(t0, Math.min(u, w)); t1 = Math.min(t1, Math.max(u, w));
  } else if (Math.abs(oy) > hh) return Infinity;
  return t0 <= t1 && t0 >= 0 && t0 <= 1 ? t0 : Infinity;
}

function segSphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, r: number): number {
  const a = dx * dx + dy * dy + dz * dz, b = ox * dx + oy * dy + oz * dz, c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return 0;
  const disc = b * b - a * c;
  if (a < 1e-12 || disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : Infinity;
}
/**
 * Segment a -> b against the two exact spheres of a character that itself moves from feet c0 to
 * c1 during the step (exact swept test, nothing can tunnel). Returns t in 0..1, or null.
 */
export function traceChar(a: V3, b: V3, c0: V3, c1: V3, scale: number): { t: number; head: boolean } | null {
  const ox = a.x - c0.x, oy = a.y - c0.y, oz = a.z - c0.z;
  const dx = b.x - c1.x - ox, dy = b.y - c1.y - oy, dz = b.z - c1.z - oz;
  const tb = segSphere(ox, oy - BODY_Y * scale, oz, dx, dy, dz, BODY_R * scale);
  const th = segSphere(ox, oy - HEAD_Y * scale, oz, dx, dy, dz, HEAD_R * scale);
  if (tb === Infinity && th === Infinity) return null;
  return th <= tb ? { t: th, head: true } : { t: tb, head: false };
}

/** Bounces the bullet off a hard surface at a shallow angle. Returns false when it stops there instead. */
export function ricochet(b: Bullet, h: WorldHit): boolean {
  const s = Math.hypot(b.vx, b.vy, b.vz), vn = b.vx * h.n.x + b.vy * h.n.y + b.vz * h.n.z;
  if (!MATS[h.mat].ricochet || b.bounces >= MAX_BOUNCES || vn >= 0 || -vn / s > 0.3) return false;
  const keep = 0.75; // tangential speed kept; the normal part keeps 45%
  b.vx = (b.vx - h.n.x * vn) * keep - h.n.x * vn * 0.45;
  b.vy = (b.vy - h.n.y * vn) * keep - h.n.y * vn * 0.45;
  b.vz = (b.vz - h.n.z * vn) * keep - h.n.z * vn * 0.45;
  b.x = h.p.x + h.n.x * 0.01; b.y = h.p.y + h.n.y * 0.01; b.z = h.p.z + h.n.z * 0.01;
  b.bounces++;
  return true;
}

/** Damage follows the kinetic energy that is left. */
export function bulletDamage(b: Bullet, head: boolean): number {
  const w = WEAPONS[b.w], s = Math.hypot(b.vx, b.vy, b.vz) / w.speed;
  return w.damage * Math.min(1, s * s) * (head ? w.headMult : 1);
}
