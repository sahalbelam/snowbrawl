import { beforeAll, describe, expect, test } from "bun:test";
import { DT, GRAVITY, JUMP_SPEED, SPRINT_SPEED, WALK_SPEED, BODY_Y, HEAD_Y } from "../game/shared/constants";
import { PADS, PROP_SPAWNS, PLAYER_SPAWNS, TEAM_SPAWNS, ZOMBIE_SPAWNS } from "../game/shared/map";
import { moveCharacter, type Blocker, type DynBody, type MoveEnv } from "../game/shared/movement";
import { newPlayerState, PLAYER_DIMS, stepPlayer, type PlayerState } from "../game/shared/player";
import { Btn, PropKind, type Cmd, type V3 } from "../game/shared/types";
import { bulletDamage, flyBullet, newBullet, ricochet, traceChar, traceWorld } from "../game/shared/ballistics";
import { initPhysics, PROPS, RAPIER, SimWorld, yawQuat } from "../game/shared/world";
import { aimDir, shotDirs, WEAPONS } from "../game/shared/weapons";

let sim: SimWorld;
beforeAll(async () => { await initPhysics(); sim = new SimWorld(); });

const env = (s = sim, blockers: Blocker[] = [], bodies = new Map<number, DynBody>()): MoveEnv => ({ sim: s, selfId: 1, blockers, dyn: (h) => bodies.get(h) });
const at = (x: number, y: number, z: number): PlayerState => Object.assign(newPlayerState(), { x, y, z });
let seq = 0;
const cmd = (buttons: number, yaw = 0, pitch = 0): Cmd => ({ seq: ++seq, buttons, slot: 0, yaw, pitch, viewTick: 0 });
const run = (s: PlayerState, secs: number, buttons: number, yaw = 0, e = env(), each?: (i: number) => void) => {
  const n = Math.round(secs / DT);
  for (let i = 0; i < n; i++) { stepPlayer(s, cmd(buttons, yaw), e); each?.(i); }
  return s;
};
const E = -Math.PI / 2, W = Math.PI / 2; // yaw looking +x / -x
const dynOf = (b: RAPIER.RigidBody): DynBody => ({
  mass: b.mass(), velAt: (p) => b.velocityAtPoint(p), push: (p, j) => b.applyImpulseAtPoint(j, p, true),
});

describe("movement", () => {
  test("rests on the ground without drifting or sinking", () => {
    const s = run(at(10, 0.5, 18), 3, 0);
    expect(s.grounded).toBe(1);
    expect(Math.abs(s.y)).toBeLessThan(0.03);
    expect(Math.hypot(s.x - 10, s.z - 18)).toBeLessThan(0.01);
  });
  test("reaches exactly walk and sprint speed and stops quickly", () => {
    const s = run(at(8, 0.02, 18), 0.1, 0);
    run(s, 0.5, Btn.Fwd, E);
    expect(s.vx).toBeCloseTo(WALK_SPEED, 2);
    const x0 = s.x; run(s, 0.5, Btn.Fwd | Btn.Sprint, E);
    expect(s.vx).toBeCloseTo(SPRINT_SPEED, 2);
    expect(s.x - x0).toBeGreaterThan(SPRINT_SPEED * 0.5 * 0.95);
    run(s, 0.3, 0); expect(Math.hypot(s.vx, s.vz)).toBeLessThan(0.01);
  });
  test("jump apex and air time match v^2/2g and 2v/g", () => {
    const s = run(at(10, 0.02, 18), 0.2, 0); const y0 = s.y;
    let top = 0, air = 0;
    run(s, 1.2, Btn.Jump, 0, env(), () => { top = Math.max(top, s.y); if (!s.grounded) air++; });
    expect(top - y0).toBeCloseTo((JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY), 1);
    expect(Math.abs(air * DT - (2 * JUMP_SPEED) / GRAVITY)).toBeLessThan(0.04);
    expect(s.grounded).toBe(1); // holding jump does not auto-repeat
  });
  test("walks up the tower ramp and back down without leaving the ground", () => {
    const s = run(at(17, 0.02, 0.0), 0.05, 0); s.z = 0; s.x = 15;
    let airborne = 0;
    run(s, 1.9, Btn.Fwd, W, env(), () => { if (!s.grounded) airborne++; });
    expect(s.y).toBeGreaterThan(3.4);
    s.vx = 0;
    run(s, 2.0, Btn.Fwd, E, env(), () => { if (!s.grounded) airborne++; });
    expect(s.y).toBeLessThan(0.1);
    expect(airborne).toBeLessThan(4);
  });
  test("speed along a slope equals speed on the flat", () => {
    const s = run(at(12.5, 0.35, 0), 0.3, Btn.Fwd, W); const p = { ...s };
    run(s, 0.4, Btn.Fwd, W);
    expect(Math.hypot(s.x - p.x, s.y - p.y) / 0.4).toBeCloseTo(WALK_SPEED, 0);
  });
  test("steps up onto the two-step stage without jumping", () => {
    const s = run(at(-20, 0.02, 24), 1.0, Btn.Fwd, W);
    expect(s.x).toBeLessThan(-24); expect(s.y).toBeGreaterThan(0.65);
  });
  test("never passes through walls, at any angle, even at 60 m/s", () => {
    for (let i = 0; i < 48; i++) {
      const s = at(15, 1, 28); const a = (i / 48) * Math.PI * 2;
      s.vx = Math.cos(a) * 60; s.vz = Math.sin(a) * 60; s.vy = 4;
      run(s, 1.5, Btn.Fwd, a * 3);
      expect(Math.abs(s.x)).toBeLessThan(35.5); expect(Math.abs(s.z)).toBeLessThan(35.5); expect(s.y).toBeGreaterThan(-0.05);
    }
  });
  test("slides along walls and does not stick in corners", () => {
    const s = run(at(30, 0.02, -35), 0.1, 0);
    run(s, 0.6, Btn.Fwd, -0.6); // into the north wall, drifting right
    expect(s.x).toBeGreaterThan(31.2);
  });
  test("ice is slippery", () => {
    const s = run(at(-8, 0.06, 7), 0.1, 0); s.vx = 6; run(s, 0.4, 0);
    expect(s.vx).toBeGreaterThan(3);
  });
  test("random walk for a long time: always inside, never in solid, never NaN", () => {
    let r = 12345; const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (const sp of [...PLAYER_SPAWNS, ...TEAM_SPAWNS]) {
      const s = at(sp.pos.x, sp.pos.y, sp.pos.z); let yaw = 0, b = 0;
      run(s, 15, 0, 0, env(), (i) => {
        if (i % 40 === 0) { yaw = rnd() * 7; b = Btn.Fwd | (rnd() < 0.5 ? Btn.Sprint : 0) | (rnd() < 0.4 ? Btn.Jump : 0); }
        stepPlayer(s, cmd(b, yaw), env());
      });
      expect(Number.isFinite(s.x + s.y + s.z + s.vx + s.vy + s.vz)).toBe(true);
      expect(Math.abs(s.x)).toBeLessThan(35.5); expect(Math.abs(s.z)).toBeLessThan(35.5);
      expect(s.y).toBeGreaterThan(-0.05); expect(s.y).toBeLessThan(9);
      let deep = 0;
      sim.world.intersectionsWithShape({ x: s.x, y: s.y + 0.88, z: s.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Capsule(0.28, 0.57), () => { deep++; return true; });
      expect(deep).toBe(0);
    }
  });
  test("all spawn points are free and grounded", () => {
    for (const p of [...PLAYER_SPAWNS.map((s) => s.pos), ...TEAM_SPAWNS.map((s) => s.pos), ...ZOMBIE_SPAWNS]) {
      const s = run(at(p.x, p.y + 0.02, p.z), 0.5, 0);
      expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeLessThan(0.05); expect(Math.abs(s.y - p.y)).toBeLessThan(0.1);
    }
  });
  test("launch pads land where they aim", () => {
    for (const p of PADS) {
      const s = at(p.pos.x, p.pos.y + 0.02, p.pos.z); run(s, 0.05, 0);
      expect(s.vy).toBeGreaterThan(8); run(s, 1.6, 0);
      expect(s.y).toBeGreaterThan(2); expect(s.grounded).toBe(1);
    }
  });
  test("is deterministic", () => {
    const go = () => { const w = new SimWorld(), s = at(12, 0.05, 20); for (let i = 0; i < 2000; i++) stepPlayer(s, { seq: i, buttons: (i >> 5) & 63, slot: 0, yaw: Math.fround(i * 0.01), pitch: 0, viewTick: 0 }, env(w)); w.free(); return JSON.stringify(s); };
    expect(go()).toBe(go());
  });
  test("characters cannot walk through each other", () => {
    const o: Blocker = { id: 2, x: 14, y: 0, z: 18, vx: 0, vy: 0, vz: 0, r: 0.6, h: 1.76, mass: 1e6 };
    const s = run(at(10, 0.02, 18), 1.5, Btn.Fwd, E, env(sim, [o]));
    expect(s.x).toBeLessThan(13.1);
  });
});

describe("rigid bodies", () => {
  const scene = (kind: PropKind, p: V3, vel?: V3) => {
    const w = new SimWorld(), b = w.addProp(kind, p, yawQuat(0), true); if (vel) b.setLinvel(vel, true);
    const m = new Map<number, DynBody>([[b.collider(0).handle, dynOf(b)]]);
    return { w, b, e: env(w, [], m) };
  };
  test("props weigh what the table says", () => {
    for (const k of [0, 1, 2, 3, 4, 5, 6]) { const { w, b } = scene(k, { x: 10, y: 3, z: 18 }); w.world.step(); expect(b.mass()).toBeCloseTo(PROPS[k].mass, 2); w.free(); }
  });
  test("a player pushes a wooden crate faster than a metal one", () => {
    const go = (k: PropKind) => {
      const { w, b, e } = scene(k, { x: 14, y: PROPS[k].hy + 0.01, z: 18 }); const s = at(11, 0.02, 18);
      run(s, 1.2, Btn.Fwd, E, e, () => w.world.step()); const d = b.translation().x - 14; w.free(); return { d, x: s.x };
    };
    const c = go(PropKind.Crate), m = go(PropKind.MetalCrate);
    console.log("pushed crate", c, "metal", m);
    expect(c.d).toBeGreaterThan(1); expect(m.d).toBeGreaterThan(0.01); expect(c.d).toBeGreaterThan(m.d * 1.3);
  });
  test("a flying crate transfers momentum", () => {
    const { w, b, e } = scene(PropKind.Crate, { x: 14, y: 0.9, z: 18 }, { x: -12, y: 0, z: 0 });
    const s = run(at(12.2, 0.02, 18), 0.1, 0, 0, env(w)); let crush = 0, v = 0, before = 0, after = 0;
    for (let i = 0; i < 60 && !crush; i++) {
      before = s.vx * 80 + b.linvel().x * 35;
      crush = stepPlayer(s, cmd(0), e).move.crush; v = s.vx; after = s.vx * 80 + b.linvel().x * 35;
      w.world.step();
    }
    console.log("hit by crate: crush J", crush, "player v", v, "momentum", before, "->", after);
    expect(crush).toBeGreaterThan(1000); expect(v).toBeLessThan(-3); expect(Math.abs(after - before) / Math.abs(before)).toBeLessThan(0.05); w.free();
  });
  test("standing on a crate is stable", () => {
    const { w, b, e } = scene(PropKind.Crate, { x: 10, y: 0.51, z: 18 }); const s = at(10, 1.2, 18);
    run(s, 3, 0, 0, e, () => w.world.step());
    expect(s.y).toBeCloseTo(1, 1); expect(s.grounded).toBe(1); expect(Math.hypot(b.translation().x - 10, b.translation().z - 18)).toBeLessThan(0.1); w.free();
  });
  test("map props come to rest where they were placed", () => {
    const w = new SimWorld(); const bs = PROP_SPAWNS.map((p) => w.addProp(p.kind, { ...p.pos, y: p.pos.y + PROPS[p.kind].hy + 0.005 }, yawQuat(p.yaw), true));
    for (let i = 0; i < 600; i++) w.world.step();
    bs.forEach((b, i) => { const t = b.translation(), p = PROP_SPAWNS[i]; const d = Math.hypot(t.x - p.pos.x, t.z - p.pos.z); if (d > 0.25) console.log("moved", p.kind, p.pos, d); expect(d).toBeLessThan(0.5); });
    w.free();
  });
});

describe("ballistics", () => {
  test("free flight matches the analytic parabola (drag removed) and drops visibly at range", () => {
    const b = newBullet(0, { x: 0, y: 100, z: 0 }, { x: 1, y: 0, z: 0 }); const k = WEAPONS[0].drag; WEAPONS[0].drag = 0;
    for (let i = 0; i < 120; i++) Object.assign(b, flyBullet(b, DT)); WEAPONS[0].drag = k;
    expect(b.x).toBeCloseTo(240, 3); expect(b.y).toBeCloseTo(100 - GRAVITY / 2, 3);
  });
  test("drag slows bullets and lowers damage", () => {
    const b = newBullet(1, { x: 0, y: 100, z: 0 }, { x: 1, y: 0, z: 0 }); while (b.x < 20) Object.assign(b, flyBullet(b, DT));
    expect(bulletDamage(b, false)).toBeLessThan(WEAPONS[1].damage * 0.7);
  });
  test("fast bullets do not tunnel through a thin wall", () => {
    let missed = 0;
    for (let i = 0; i < 200; i++) {
      const b = newBullet(2, { x: 3, y: 1.5, z: 33 + i * 0.01 }, { x: 0, y: 0, z: -1 }); let hit = null;
      for (let t = 0; t < 10 && !hit; t++) { const e = flyBullet(b, DT); hit = traceWorld(sim, b, e); Object.assign(b, e); }
      if (!hit || Math.abs(hit.p.z - 28.2) > 0.01) missed++;
    }
    expect(missed).toBe(0);
  });
  test("exact sphere hits, head and body, including a moving target", () => {
    const c = { x: 0, y: 0, z: -10 };
    const shoot = (y: number, x = 0) => traceChar({ x, y, z: 0 }, { x, y, z: -20 }, c, c, 1);
    expect(shoot(HEAD_Y)?.head).toBe(true); expect(shoot(BODY_Y)?.head).toBe(false);
    expect(shoot(HEAD_Y, 0.33)).toBeNull(); expect(shoot(HEAD_Y, 0.3)?.head).toBe(true); expect(shoot(1.78)).toBeNull();
    expect(traceChar({ x: 0, y: 0.6, z: 0 }, { x: 0, y: 0.6, z: -20 }, { x: -2, y: 0, z: -10 }, { x: 2, y: 0, z: -10 }, 1)).not.toBeNull();
    expect(traceChar({ x: 0, y: 0.6, z: 0 }, { x: 0, y: 0.6, z: -20 }, { x: 2, y: 0, z: -10 }, { x: 6, y: 0, z: -10 }, 1)).toBeNull();
  });
  test("ricochets off ice at a shallow angle only", () => {
    const go = (dir: V3) => { const l = Math.hypot(dir.x, dir.y, dir.z); const b = newBullet(0, { x: -9, y: 0.4, z: 6 }, { x: dir.x / l, y: dir.y / l, z: dir.z / l }); for (let i = 0; i < 20; i++) { const e = flyBullet(b, DT), h = traceWorld(sim, b, e); if (h) return { mat: h.mat, r: ricochet(b, h), vy: b.vy }; Object.assign(b, e); } };
    const a = go({ x: 1, y: -0.1, z: 0 }), c = go({ x: 1, y: -1, z: 0 });
    expect(a).toMatchObject({ mat: "ice", r: true }); expect(a!.vy).toBeGreaterThan(0); expect(c!.r).toBe(false);
  });
  test("spread stays inside its cone and is reproducible", () => {
    const f = aimDir(0.7, 0.3), d = shotDirs(1, 0.7, 0.3, 0.045, 99);
    expect(d).toEqual(shotDirs(1, 0.7, 0.3, 0.045, 99)); for (const p of d) expect(Math.acos(p.x * f.x + p.y * f.y + p.z * f.z)).toBeLessThan(0.0451);
  });
  test("fire rate, magazine and automatic reload", () => {
    const s = at(10, 0.02, 18); let n = 0; for (let i = 0; i < 119; i++) if (stepPlayer(s, cmd(Btn.Fire), env()).shot) n++;
    expect(n).toBe(10); for (let i = 0; i < 260; i++) if (stepPlayer(s, cmd(Btn.Fire), env()).shot) n++;
    expect(n).toBe(30); expect(s.reload).toBeGreaterThan(0); run(s, 2, 0); expect(s.ammo0).toBe(30);
  });
});

test("speed: one player step", () => {
  const s = at(10, 0.02, 18), t = performance.now(); run(s, 60, Btn.Fwd | Btn.Sprint, 0, env(), (i) => { if (i % 200 === 0) s.vx = 5; });
  console.log("us per player step", (((performance.now() - t) / 7200) * 1000).toFixed(1));
});
