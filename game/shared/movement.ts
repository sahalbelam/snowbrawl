// Character movement: a swept capsule with real momentum. Runs on the server for everyone and,
// with identical code and inputs, in the browser to predict the local player.
import { GRAVITY, JUMP_SPEED, MIN_GROUND_Y, STEP_HEIGHT } from "./constants";
import { MATS, type Mat } from "./map";
import type { V3 } from "./types";
import { ID_QUAT, RAPIER, SOLID, type SimWorld } from "./world";

/** x,y,z are the FEET. grounded is 0/1 and air counts seconds since the last ground contact (numbers so they serialize). */
export interface MoveState { x: number; y: number; z: number; vx: number; vy: number; vz: number; grounded: number; air: number }
export interface CharDims { r: number; h: number; mass: number }
/** Another character standing in the way. Feet position. */
export interface Blocker { id: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; h: number; mass: number }
/** A dynamic body. The client supplies no `push`: it knows how the crate affects the player, the server moves the crate. */
export interface DynBody { mass: number; velAt(p: V3): V3; push?(p: V3, impulse: V3): void }
export interface MoveEnv {
  sim: SimWorld;
  selfId: number;
  blockers: Blocker[];
  /** Dynamic body behind a collider handle, or undefined for static geometry. */
  dyn(colliderHandle: number): DynBody | undefined;
}
export interface MoveResult {
  landed: number; // downward speed at touchdown this step, 0 if none
  crush: number; // kinetic energy (J) of a prop that slammed into the character this step
  pad: boolean; // launched by a pad this step
  ground: Mat | null;
}

const SKIN = 0.01; // casts stop this far from surfaces
const GAP = 0.004; // extra clearance so sliding along a surface never re-hits it
const GROUND_ACCEL = 62; // traction limit, m/s^2, scaled by the material's grip
const AIR_ACCEL = 16;
const COYOTE = 0.09;
const PUSH_FORCE = 1100; // N, sustained push a character can apply to a prop

const shapes = new Map<string, RAPIER.Capsule>();
function capsule(r: number, h: number): RAPIER.Capsule {
  const k = r + "/" + h;
  let c = shapes.get(k);
  if (!c) shapes.set(k, (c = new RAPIER.Capsule(Math.max(0.001, h / 2 - r), r)));
  return c;
}

interface Ground { dist: number; n: V3; handle: number; p: V3 }

/**
 * The capsule's round bottom touches the edge of a low step with a steep normal. If there is walkable
 * ground on top of that edge, at most a step above the feet, it is a curb to roll over, not a wall.
 */
function isCurb(sim: SimWorld, w: V3, n: V3, feet: number): boolean {
  if (n.y < 0.05) return false;
  const l = Math.hypot(n.x, n.z);
  if (l < 1e-4) return true;
  const o = { x: w.x - (n.x / l) * 0.05, y: w.y + 0.12, z: w.z - (n.z / l) * 0.05 };
  const hit = sim.world.castRayAndGetNormal(new RAPIER.Ray(o, { x: 0, y: -1, z: 0 }), 0.24, true, undefined, SOLID);
  return !!hit && hit.timeOfImpact > 1e-4 && hit.normal.y >= MIN_GROUND_Y && o.y - hit.timeOfImpact - feet <= STEP_HEIGHT;
}

function probeGround(s: MoveState, d: CharDims, sim: SimWorld, max: number): Ground | null {
  const c = { x: s.x, y: s.y + d.h / 2, z: s.z };
  const hit = sim.world.castShape(c, ID_QUAT, { x: 0, y: -1, z: 0 }, capsule(d.r, d.h), SKIN, max, false, undefined, SOLID);
  if (!hit) return null;
  const n = hit.normal1;
  if (n.y < MIN_GROUND_Y && !isCurb(sim, hit.witness1, n, s.y - hit.time_of_impact)) return null;
  return { dist: Math.max(0, hit.time_of_impact), n: { x: n.x, y: n.y, z: n.z }, handle: hit.collider.handle, p: { ...hit.witness1 } };
}

/**
 * Advances one character by dt.
 * wishX/wishZ: unit (or zero) horizontal direction; speed: target ground speed; jump: jump requested now.
 */
export function moveCharacter(s: MoveState, wishX: number, wishZ: number, speed: number, jump: boolean, d: CharDims, env: MoveEnv, dt: number): MoveResult {
  const { sim } = env, { world } = sim;
  const shape = capsule(d.r, d.h);
  const out: MoveResult = { landed: 0, crush: 0, pad: false, ground: null };

  // 1. Push out of anything overlapping, and take momentum from props flying into us.
  world.intersectionsWithShape({ x: s.x, y: s.y + d.h / 2, z: s.z }, ID_QUAT, capsule(d.r + 0.1, d.h + 0.2), (c) => {
    touching.push(c);
    return true;
  }, undefined, SOLID);
  for (const c of touching) {
    const ct = c.contactShape(shape, { x: s.x, y: s.y + d.h / 2, z: s.z }, ID_QUAT, 0.1);
    if (!ct) continue;
    const n = ct.normal1; // away from the obstacle, towards us
    const body = env.dyn(c.handle);
    if (body) {
      const bv = body.velAt(ct.point1);
      const into = bv.x * n.x + bv.y * n.y + bv.z * n.z; // speed of the prop towards us
      const rel = into - (s.vx * n.x + s.vy * n.y + s.vz * n.z);
      if (into > 0.5 && rel > 0 && ct.distance < rel * dt + SKIN) {
        const mu = (body.mass * d.mass) / (body.mass + d.mass), J = mu * rel * 1.15;
        s.vx += (n.x * J) / d.mass; s.vy += (Math.max(0, n.y) * J) / d.mass; s.vz += (n.z * J) / d.mass;
        body.push?.(ct.point1, { x: -n.x * J, y: -n.y * J, z: -n.z * J });
        out.crush = Math.max(out.crush, 0.5 * mu * into * into);
        if (Math.hypot(n.x, n.z) * J / d.mass > 1.5) s.grounded = 0;
      }
    }
    if (ct.distance < SKIN * 0.5) {
      const push = Math.min(0.25, SKIN - ct.distance);
      s.x += n.x * push; s.y += n.y * push; s.z += n.z * push;
    }
  }
  touching.length = 0;

  // 2. What are we standing on?
  let g: Ground | null = null;
  if (s.grounded || s.vy <= 0) g = probeGround(s, d, sim, s.grounded ? 0.06 : 0.015);
  if (g && !s.grounded && s.vx * g.n.x + s.vy * g.n.y + s.vz * g.n.z > 0.5) g = null; // moving away from it
  let gv: V3 = ZERO, gbody: DynBody | undefined;
  if (g) {
    out.ground = sim.matOf(g.handle);
    gbody = env.dyn(g.handle);
    if (gbody) gv = gbody.velAt(g.p);
  }
  s.air = g ? 0 : s.air + dt;

  // 3. Accelerate. Traction and pushing off both act on the ground body as well (Newton's third law).
  const wl = Math.hypot(wishX, wishZ);
  let slopeVy = 0;
  if (g) {
    const grip = MATS[out.ground!].grip;
    let dx = wishX * speed + gv.x - s.vx, dz = wishZ * speed + gv.z - s.vz;
    const dl = Math.hypot(dx, dz), max = GROUND_ACCEL * (gbody ? 0.4 : 1) * grip * dt;
    if (dl > max) { dx *= max / dl; dz *= max / dl; }
    s.vx += dx; s.vz += dz;
    if (g.n.y >= MIN_GROUND_Y) slopeVy = -(g.n.x * s.vx + g.n.z * s.vz) / g.n.y;
    gbody?.push?.(g.p, { x: -dx * d.mass, y: -d.mass * GRAVITY * dt, z: -dz * d.mass });
    // Ice on a slope: gravity wins over what little traction there is.
    if (grip < 0.5 && g.n.y < 0.999) { s.vx += g.n.x * g.n.y * GRAVITY * dt; s.vz += g.n.z * g.n.y * GRAVITY * dt; }
  } else if (wl > 0) {
    const add = speed - (s.vx * wishX + s.vz * wishZ);
    if (add > 0) { const a = Math.min(add, AIR_ACCEL * dt); s.vx += wishX * a; s.vz += wishZ * a; }
  }

  let walking = !!g;
  if (jump && s.air <= COYOTE) {
    s.vy = JUMP_SPEED + Math.max(0, slopeVy) + Math.max(0, gv.y);
    gbody?.push?.(g!.p, { x: 0, y: -d.mass * JUMP_SPEED, z: 0 });
    s.air = COYOTE + 1; walking = false;
  } else if (g) {
    for (const p of sim.map.pads)
      if (Math.abs(s.y - p.pos.y) < 0.4 && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < p.r) {
        s.vx = p.vel.x; s.vy = p.vel.y; s.vz = p.vel.z; s.air = COYOTE + 1; walking = false; out.pad = true;
      }
  }

  // 4. Other characters: vertical capsules, momentum exchange plus separation.
  let sepX = 0, sepY = 0, sepZ = 0;
  for (const o of env.blockers) {
    if (o.id === env.selfId) continue;
    const R = o.r + d.r, hx = s.x - o.x, hz = s.z - o.z, h2 = hx * hx + hz * hz;
    if (h2 > R * R) continue;
    const a0 = s.y + d.r, a1 = s.y + d.h - d.r, b0 = o.y + o.r, b1 = o.y + o.h - o.r;
    const hy = a0 > b1 ? a0 - b1 : b0 > a1 ? a1 - b0 : 0;
    const dist = Math.sqrt(h2 + hy * hy);
    if (dist >= R) continue;
    let nx = 1, ny = 0, nz = 0;
    if (dist > 1e-4) { nx = hx / dist; ny = hy / dist; nz = hz / dist; } else if (env.selfId < o.id) nx = -1;
    const share = o.mass / (o.mass + d.mass);
    const rel = (s.vx - o.vx) * nx + (s.vy - o.vy) * ny + (s.vz - o.vz) * nz;
    if (rel < 0) { s.vx -= nx * rel * share; if (!walking) s.vy -= ny * rel * share; s.vz -= nz * rel * share; }
    const sep = Math.min(3.5, ((R - dist) * share * 0.35) / dt);
    sepX += nx * sep; sepZ += nz * sep; if (!walking) sepY += Math.max(0, ny) * sep;
  }

  // 5. Sweep. `m` is the velocity used to travel this step, s.v the momentum that is kept.
  const m = { x: s.vx + sepX, y: 0, z: s.vz + sepZ };
  let scale = 1;
  if (walking) {
    m.y = -(g!.n.x * m.x + g!.n.z * m.z) / g!.n.y;
    const hl = Math.hypot(m.x, m.z);
    if (g!.n.y >= MIN_GROUND_Y && hl > 1e-6) { scale = 1 / Math.hypot(1, m.y / hl); m.x *= scale; m.y *= scale; m.z *= scale; } // same speed along slopes
    else if (g!.n.y < MIN_GROUND_Y) m.y = Math.max(0, m.y); // rolling over a curb
    s.vy = gv.y;
    m.y += gv.y;
  } else {
    m.y = s.vy - 0.5 * GRAVITY * dt + sepY;
    s.vy -= GRAVITY * dt;
  }

  let left = dt;
  planes.length = 0;
  for (let i = 0; i < 5 && left > 1e-7; i++) {
    if (m.x * m.x + m.y * m.y + m.z * m.z < 1e-10) break;
    const hit = world.castShape({ x: s.x, y: s.y + d.h / 2, z: s.z }, ID_QUAT, m, shape, SKIN, left, false, undefined, SOLID);
    if (!hit) { s.x += m.x * left; s.y += m.y * left; s.z += m.z * left; break; }
    const t = Math.max(0, hit.time_of_impact);
    let { x: nx, y: ny, z: nz } = hit.normal1;
    s.x += m.x * t + nx * GAP; s.y += m.y * t + ny * GAP; s.z += m.z * t + nz * GAP;
    left -= t;

    const body = env.dyn(hit.collider.handle);
    if (ny >= MIN_GROUND_Y) {
      // Floor or walkable slope.
      const into = -(s.vx * nx + s.vy * ny + s.vz * nz);
      if (!walking) {
        if (into > 0) {
          out.landed = Math.max(out.landed, into);
          body?.push?.(hit.witness1, { x: 0, y: -Math.min(into, 8) * Math.min(d.mass, body.mass), z: 0 });
          s.vx += nx * into; s.vy += ny * into; s.vz += nz * into;
        }
      }
    } else if (walking && ny > 0.05 && isCurb(sim, hit.witness1, hit.normal1, s.y)) {
      const vy = -(nx * m.x + nz * m.z) / ny;
      m.y = vy + 0.02; // roll up over the edge, horizontal speed unchanged
      continue;
    } else {
      if (walking) { const l = Math.hypot(nx, nz); if (l > 1e-4) { nx /= l; nz /= l; ny = 0; } } // steep things act as walls while walking
      const vn = s.vx * nx + s.vy * ny + s.vz * nz;
      if (body) {
        const bv = body.velAt(hit.witness1), bn = bv.x * nx + bv.y * ny + bv.z * nz;
        const rel = bn - vn; // closing speed
        if (rel > 0) {
          const mu = (body.mass * d.mass) / (body.mass + d.mass);
          // A hard hit is an inelastic collision; leaning on it is limited by how hard legs can push.
          const J = mu * Math.max(0, rel - 0.7) + Math.min(mu * Math.min(rel, 0.7), PUSH_FORCE * dt);
          body.push?.(hit.witness1, { x: -nx * J, y: -ny * J, z: -nz * J });
          const dv = rel - J / body.mass; // we end up moving with it
          s.vx += nx * dv; s.vy += ny * dv; s.vz += nz * dv;
        }
      } else if (vn < 0) { s.vx -= nx * vn; s.vy -= ny * vn; s.vz -= nz * vn; }
    }

    // Clip the travel velocity against every plane met so far (handles corners and creases).
    planes.push(nx, ny, nz);
    const cnt = planes.length / 3;
    const ox = m.x, oy = m.y, oz = m.z;
    let ok = false;
    for (let a = 0; a < cnt && !ok; a++) {
      const px = planes[a * 3], py = planes[a * 3 + 1], pz = planes[a * 3 + 2], k = Math.min(0, ox * px + oy * py + oz * pz);
      m.x = ox - px * k; m.y = oy - py * k; m.z = oz - pz * k;
      ok = true;
      for (let b = 0; b < cnt; b++)
        if (b !== a && m.x * planes[b * 3] + m.y * planes[b * 3 + 1] + m.z * planes[b * 3 + 2] < -1e-5) { ok = false; break; }
    }
    if (!ok) {
      if (cnt !== 2) break;
      const [ax, ay, az, bx, by, bz] = planes; // slide along the crease
      let cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
      const cl = Math.hypot(cx, cy, cz) || 1; cx /= cl; cy /= cl; cz /= cl;
      const k = ox * cx + oy * cy + oz * cz;
      m.x = cx * k; m.y = cy * k; m.z = cz * k;
    }
  }

  // 6. Stay glued to the ground when walking down slopes and steps.
  if (walking) {
    const after = probeGround(s, d, sim, STEP_HEIGHT + 0.05);
    if (after) { s.y -= Math.max(0, after.dist - GAP); s.grounded = 1; }
    else { s.grounded = 0; s.vy = Math.max(slopeVy * scale, -6) + gv.y; } // walked off an edge, keep the slope's momentum
  } else {
    const after = s.vy <= 0.01 || out.landed > 0 ? probeGround(s, d, sim, 0.015) : null;
    s.grounded = after ? 1 : 0;
    if (after) s.vy = 0;
  }
  return out;
}

const ZERO: V3 = { x: 0, y: 0, z: 0 };
const planes: number[] = [];
const touching: RAPIER.Collider[] = [];

