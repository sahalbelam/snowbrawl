// What every arena must satisfy. One map only: MAP=jungle bun test tests/maps.test.ts
import { beforeAll, describe, expect, test } from "bun:test";
import { DT } from "../game/shared/constants";
import { MAPS, MAP_IDS } from "../game/shared/maps";
import type { MoveEnv } from "../game/shared/movement";
import { newPlayerState, stepPlayer, type PlayerState } from "../game/shared/player";
import { Btn, type Cmd, type V3 } from "../game/shared/types";
import { rng } from "../game/shared/weapons";
import { PROPS, RAPIER, SOLID, SimWorld, initPhysics, yawQuat } from "../game/shared/world";
import { getNav, type Nav } from "../game/server/nav";

for (const id of MAP_IDS.filter((m) => !process.env.MAP || m === process.env.MAP)) describe(id, () => {
  const map = MAPS[id];
  let sim: SimWorld, nav: Nav, env: MoveEnv;
  beforeAll(async () => {
    await initPhysics();
    sim = new SimWorld(map); env = { sim, selfId: 1, blockers: [], dyn: () => undefined };
    const t = performance.now(); nav = getNav(map);
    console.log(`${id}: ${map.pieces.length} pieces, ${map.props.length} props, nav ${nav.nodes.length} nodes in ${(performance.now() - t).toFixed(0)} ms`);
  });
  const at = (p: V3): PlayerState => Object.assign(newPlayerState(), { x: p.x, y: p.y, z: p.z });
  const cmd = (buttons: number, yaw = 0): Cmd => ({ seq: 1, buttons, slot: 0, yaw, pitch: 0, viewTick: 0 });
  const inside = (s: V3) => { expect(Number.isFinite(s.x + s.y + s.z)).toBe(true); expect(Math.abs(s.x)).toBeLessThan(map.half); expect(Math.abs(s.z)).toBeLessThan(map.half); expect(s.y).toBeGreaterThan(-0.1); };
  const overlaps = (x: number, y: number, z: number, k: number) => !!sim.world.intersectionWithShape({ x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Capsule(0.27 * k, 0.57 * k), undefined, SOLID);

  test("is big and has enough of everything", () => {
    expect(map.half).toBeGreaterThanOrEqual(52);
    expect(map.playerSpawns.length).toBeGreaterThanOrEqual(20); expect(map.teamSpawns.length).toBeGreaterThanOrEqual(8); expect(map.zombieSpawns.length).toBeGreaterThanOrEqual(16);
    expect(map.pickups.length).toBeGreaterThanOrEqual(12); expect(map.pads.length).toBeGreaterThanOrEqual(4);
    expect(map.props.length).toBeGreaterThanOrEqual(30); expect(map.props.length).toBeLessThanOrEqual(64);
    expect(map.pieces.length).toBeLessThanOrEqual(700);
  });
  test("spawn points are free, on the ground, and roomy enough for a brute where zombies appear", () => {
    for (const p of [...map.playerSpawns.map((s) => s.pos), ...map.teamSpawns.map((s) => s.pos), ...map.zombieSpawns]) {
      const s = at({ ...p, y: p.y + 0.02 });
      for (let i = 0; i < 60; i++) stepPlayer(s, cmd(0), env);
      if (Math.hypot(s.x - p.x, s.z - p.z) > 0.05 || Math.abs(s.y - p.y) > 0.12) throw new Error(`spawn ${JSON.stringify(p)} settles at ${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)}`);
    }
    for (const p of map.zombieSpawns) if (overlaps(p.x, p.y + 1.36, p.z, 1.5)) throw new Error(`no room for a brute at ${JSON.stringify(p)}`);
    for (const p of map.playerSpawns) for (const q of map.props) if (Math.hypot(p.pos.x - q.pos.x, p.pos.z - q.pos.z) < 1.3 && Math.abs(p.pos.y - q.pos.y) < 1.8) throw new Error(`prop on spawn ${JSON.stringify(p.pos)}`);
  });
  test("pickups float above solid, reachable ground", () => {
    for (const p of map.pickups) {
      const h = sim.world.castRay(new RAPIER.Ray({ x: p.pos.x, y: p.pos.y + 1, z: p.pos.z }, { x: 0, y: -1, z: 0 }), 3, true, undefined, SOLID);
      expect(h).not.toBeNull(); expect(Math.abs(h!.timeOfImpact - 1)).toBeLessThan(0.12);
    }
  });
  test("launch pads land where they claim", () => {
    for (const p of map.pads) {
      const s = at({ ...p.pos, y: p.pos.y + 0.02 }); let up = 0, t = 0;
      for (; t < 5 / DT; t++) { stepPlayer(s, cmd(0), env); up = Math.max(up, s.vy); if (up > 3 && s.grounded) break; }
      if (Math.hypot(s.x - p.land.x, s.z - p.land.z) > 1.5 || Math.abs(s.y - p.land.y) > 0.5) throw new Error(`pad ${JSON.stringify(p.pos)} lands at ${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)}`);
      expect(up).toBeGreaterThan(5);
    }
  });
  test("props rest where they were placed", () => {
    const w = new SimWorld(map);
    const bs = map.props.map((p) => w.addProp(p.kind, { ...p.pos, y: p.pos.y + PROPS[p.kind].hy + 0.005 }, yawQuat(p.yaw), true));
    for (let i = 0; i < 480; i++) w.world.step();
    bs.forEach((b, i) => { const t = b.translation(), p = map.props[i], d = Math.hypot(t.x - p.pos.x, t.z - p.pos.z); if (d > 0.4 || Math.abs(t.y - p.pos.y - PROPS[p.kind].hy) > 0.15) throw new Error(`prop ${p.kind} at ${JSON.stringify(p.pos)} moved ${d.toFixed(2)} to y ${t.y.toFixed(2)}`); });
    w.free();
  });
  test("random running and jumping never leaves the arena or ends inside something", () => {
    const r = rng(9);
    for (const sp of [...map.playerSpawns, ...map.teamSpawns]) {
      const s = at(sp.pos); let yaw = 0, b = 0;
      for (let i = 0; i < 20 / DT; i++) {
        if (i % 45 === 0) { yaw = r() * 7; b = Btn.Fwd | (r() < 0.5 ? Btn.Sprint : 0) | (r() < 0.4 ? Btn.Jump : 0); }
        stepPlayer(s, cmd(b, yaw), env);
      }
      inside(s);
      if (overlaps(s.x, s.y + 0.88, s.z, 1)) throw new Error(`stuck inside something at ${s.x.toFixed(2)},${s.y.toFixed(2)},${s.z.toFixed(2)}`);
    }
  });
  for (const big of [false, true]) test(`${big ? "brutes" : "zombies"} reach every place where players start or collect things`, () => {
    for (const p of [...map.playerSpawns.map((s) => s.pos), ...map.teamSpawns.map((s) => s.pos), ...(big ? [] : map.pickups.map((s) => s.pos))]) {
      const f = nav.flow(sim, [p], big);
      for (const z of map.zombieSpawns) {
        let i = nav.find(z.x, z.y, z.z, big), k = 0;
        if (i < 0 || !(f.dist[i] < 400)) throw new Error(`no way from ${JSON.stringify(z)} to ${JSON.stringify(p)}`);
        while (f.next[i] >= 0 && k++ < 900) i = f.next[i];
        const n = nav.nodes[i];
        if (Math.hypot(n.x - p.x, n.z - p.z) > (big ? 3.2 : 2.3) || Math.abs(n.y - p.y) > 1.2) throw new Error(`path ends at ${n.x},${n.y.toFixed(1)},${n.z}, not at ${JSON.stringify(p)}`);
      }
    }
  });
});
