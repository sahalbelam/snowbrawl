import { beforeAll, expect, test } from "bun:test";
import { getNav, type Nav } from "../game/server/nav";
import { ZOMBIE_SPAWNS } from "../game/shared/map";
import { SimWorld, initPhysics } from "../game/shared/world";

let nav: Nav, sim: SimWorld;
beforeAll(async () => { await initPhysics(); const t = performance.now(); nav = getNav(); sim = new SimWorld(); console.log(`nav: ${nav.nodes.length} nodes in ${(performance.now() - t).toFixed(0)} ms`); });

const targets = {
  ground: { x: 14, y: 0, z: 20 }, tower: { x: 3, y: 3.5, z: 3 }, roof: { x: 2, y: 3.6, z: 25 }, roofSouth: { x: -2, y: 3.6, z: -25 },
  ledge: { x: 29, y: 2.2, z: 0 }, house: { x: 0, y: 0, z: 25 }, stage: { x: -25, y: 0.7, z: 24 }, mound: { x: 23, y: 1.4, z: 30.5 },
};
for (const [name, p] of Object.entries(targets)) for (const big of [false, true])
  test(`every zombie spawn can reach the ${name}${big ? " (brute)" : ""}`, () => {
    const f = nav.flow(sim, [p], big);
    for (const s of ZOMBIE_SPAWNS) {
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
