import { beforeAll, expect, test } from "bun:test";
import { BIG_SCALE, LiveField, Solids, getNav, type Nav } from "../game/server/nav";
import type { V3 } from "../game/shared/types";
import { MAPS, MAP_IDS } from "../game/shared/maps";
import { BODY_R, CHAR_HEIGHT } from "../game/shared/constants";
import { G, ID_QUAT, RAPIER, STATIC_ONLY, SimWorld, groups, initPhysics } from "../game/shared/world";

let nav: Nav, sim: SimWorld;
beforeAll(async () => { await initPhysics(); const t = performance.now(); nav = getNav(MAPS.frost); sim = new SimWorld(MAPS.frost); console.log(`nav: ${nav.nodes.length} nodes in ${(performance.now() - t).toFixed(0)} ms`); });

const targets = {
  ground: { x: 14, y: 0, z: 20 }, tower: { x: 3, y: 3.5, z: 3 }, roof: { x: 2, y: 3.6, z: 25 }, roofSouth: { x: -2, y: 3.6, z: -25 },
  ledge: { x: 29, y: 2.2, z: 0 }, house: { x: 0, y: 0, z: 25 }, stage: { x: -25, y: 0.7, z: 24 }, mound: { x: 23, y: 1.4, z: 30.5 },
};
for (const [name, p] of Object.entries(targets)) for (const big of [false, true])
  test(`every zombie spawn can reach the ${name}${big ? " (brute)" : ""}`, () => {
    const f = nav.flow(sim, [p], big);
    for (const s of MAPS.frost.zombieSpawns) {
      const n = nav.find(s.x, s.y, s.z, big);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(f.dist[n]).toBeLessThan(200);
      let i = n, k = 0;
      while (f.next[i] >= 0 && k++ < 500) i = f.next[i];
      expect(Math.hypot(nav.nodes[i].x - p.x, nav.nodes[i].z - p.z)).toBeLessThan(2.3);
      expect(Math.abs(nav.nodes[i].y - p.y)).toBeLessThan(1.0);
    }
  });
test("flow field is fast", () => {
  const f = nav.flow(sim, [targets.ground], false), t = performance.now();
  for (let i = 0; i < 50; i++) nav.flow(sim, [targets.ground, targets.tower, targets.roof], false, f);
  const ms = (performance.now() - t) / 50;
  console.log(`flow field: ${ms.toFixed(2)} ms`);
  expect(ms).toBeLessThan(8);
});

test("spreading the search over many ticks gives the same field", () => {
  const whole = nav.flow(sim, [targets.ground, targets.roof], false), live = new LiveField(nav, false, 30, 500);
  live.update(0, sim, [targets.tower]);
  const first = live.current!;
  let t = 30;
  do live.update(t++, sim, [targets.ground, targets.roof]); while (live.working);
  expect(t).toBeGreaterThan(40);
  expect(live.current).not.toBe(first);
  expect(live.current!.dist).toEqual(whole.dist);
});
// The graph uses its own formulas for speed: they have to agree with the physics engine.
for (const id of MAP_IDS) test(`${id}: ground heights and body clearance match the physics engine`, () => {
  const map = MAPS[id], s = new Solids(map), { world } = new SimWorld(map), bodies = groups(0xffff, G.Static | G.Clip);
  const caps = [1, BIG_SCALE].map((k) => new RAPIER.Capsule((CHAR_HEIGHT / 2 - BODY_R) * k, BODY_R * k));
  let hits = 0, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, bad: string[] = [], N = 60000;
  // Exactly on an edge either answer is right: a difference counts only if it is still there 1 cm further on every side.
  const shifts = [0, 0.01, -0.01], near: V3[] = shifts.flatMap((dx) => shifts.flatMap((dy) => shifts.map((dz) => ({ x: dx, y: dy, z: dz }))));
  for (let i = 0; i < N; i++) {
    const x = (rnd() * 2 - 1) * (map.half - 1), z = (rnd() * 2 - 1) * (map.half - 1), y = rnd() * 7, big = i % 2 === 1;
    const engine = (dx: number, dz: number) => {
      const h = world.castRay(new RAPIER.Ray({ x: x + dx, y, z: z + dz }, { x: 0, y: -1, z: 0 }), 8, true, undefined, STATIC_ONLY);
      return h && h.timeOfImpact > 1e-4 ? y - h.timeOfImpact : null;
    };
    const down = (o: V3, want: number | null) => { const g = s.down(x + o.x, y + o.y, z + o.z, 8); return want === null || g === null ? want === g : Math.abs(want - g) < 0.02; };
    const want = engine(0, 0);
    // The engine's own ray slips through a cylinder at a few single points (and hits it 1 mm further): ask it again next to those.
    if (!near.some((o) => down(o, want)) && ![[0.001, 0], [-0.001, 0], [0, 0.001], [0, -0.001]].some(([a, b]) => down(near[0], engine(a, b)))) bad.push(`down ${x},${y},${z}: ${want}`);
    const fit = !world.intersectionWithShape({ x, y: y + (CHAR_HEIGHT / 2) * (big ? BIG_SCALE : 1), z }, ID_QUAT, caps[+big], undefined, bodies);
    if (fit) hits++;
    if (s.fits(x, y, z, big) !== fit && !near.some((o) => s.fits(x + o.x, y + o.y, z + o.z, big) === fit)) bad.push(`fits ${x},${y},${z},${big}: ${fit}`);
  }
  expect(hits).toBeGreaterThan(N * 0.2); expect(hits).toBeLessThan(N * 0.95);
  expect(bad).toEqual([]);
});
