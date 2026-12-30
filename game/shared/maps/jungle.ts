// Lost Jungle: an overgrown stepped temple between two streams, tree houses and ruins.
// Everything is laid out for one side; sym/prop2/both add the twin rotated by 180 degrees.
import { box, circle, cyl, face, prop2, ramp, shell, sym, v, type GameMap, type Pickup, type PickupType, type Piece, type Spawn } from "../map";
import { PropKind, type V3 } from "../types";

const HALF = 56, H = Math.PI / 2;
const P: Piece[] = shell(HALF, "grass", "stone", 5);
const S = (...ps: Piece[]) => P.push(...sym(...ps));
const ball = (x: number, y: number, z: number, r: number, mat: Piece["mat"]): Piece => ({ s: "ball", pos: v(x, y, z), r, mat });

// ---- Temple: crossing passages and a chamber below, a terrace, and a covered platform on top
for (const sx of [1, -1]) for (const sz of [1, -1]) P.push(
  box(sx * 6.9, 0, sz * 8.25, 10.2, 3.2, 7.5, "stone"), box(sx * 8.25, 0, sz * 3.15, 7.5, 3.2, 2.7, "stone"),
  box(sx * 11.2, 3.6, sz * 11.2, 1.6, 1.1, 1.6, "stone"), cyl(sx * 2.4, 6.4, sz * 2.4, 0.4, 3, "stone"),
);
P.push(box(0, 3.2, 0, 24.8, 0.4, 24.8, "stone"), box(0, 3.6, 0, 14, 2.8, 14, "stone"));
P.push(box(0, 9.4, 0, 6.4, 0.45, 6.4, "stone"), box(0, 9.85, 0, 4.2, 0.45, 4.2, "stone"), box(0, 10.3, 0, 2, 0.6, 2, "stone"), box(0, 6.4, 0, 1.5, 0.9, 1.5, "stone"));
S(
  ramp(16.4, 0, 7, 3.2, 8, 3.6, -H, "stone"), ramp(-7, 0, 16.4, 3.2, 8, 3.6, Math.PI, "stone"), // ground to terrace
  ramp(8.3, 3.6, 0.4, 2.6, 8, 2.8, 0, "stone"), box(8.3, 3.6, 5.7, 2.6, 2.8, 2.6, "stone"), // terrace to top
  ramp(-0.4, 3.6, 8.3, 2.6, 8, 2.8, -H, "stone"), box(-5.7, 3.6, 8.3, 2.6, 2.8, 2.6, "stone"),
  box(12.2, 3.6, -7, 0.4, 0.8, 6, "stone"), box(7, 3.6, 12.2, 6, 0.8, 0.4, "stone"),
);

// ---- Stream: overlapping flat discs give smooth banks. The theme draws the water surface along STREAM.
const BENDS = [[-13, -60], [-14, -56], [-16, -44], [-25, -33], [-27, -20], [-38, -9], [-56, -5], [-60, -5]];
export const STREAM_R = 3;
export const STREAM: readonly V3[] = (() => {
  const o: V3[] = [];
  for (let i = 1; i < BENDS.length - 2; i++) {
    const [a, b, c, d] = [BENDS[i - 1], BENDS[i], BENDS[i + 1], BENDS[i + 2]], n = Math.round(Math.hypot(c[0] - b[0], c[1] - b[1]) / 3.4);
    for (let k = 0; k < n; k++) {
      const t = k / n, f = (p: number, q: number, r: number, s: number) => 0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t * t * t);
      o.push(v(f(a[0], b[0], c[0], d[0]), 0, f(a[1], b[1], c[1], d[1])));
    }
  }
  return [...o, v(-56, 0, -5)];
})();
STREAM.forEach((p, i) => S(cyl(p.x, 0, p.z, STREAM_R, 0.03 + i * 0.0004, "water")));
S(
  box(-26.9, 0.3, -26, 6.8, 0.25, 3, "wood"), ramp(-22.4, 0, -26, 3, 2.2, 0.55, -H, "wood"), ramp(-31.4, 0, -26, 3, 2.2, 0.55, H, "wood"),
  box(-45, 0.3, -6.6, 3, 0.25, 6.8, "wood"), ramp(-45, 0, -11.1, 3, 2.2, 0.55, 0, "wood"), ramp(-45, 0, -2.1, 3, 2.2, 0.55, Math.PI, "wood"),
);
for (const [x, z, r] of [[9, -37, 2.6], [36, -10, 2.2], [14, 28, 2.4]]) S(cyl(x, 0, z, r, 0.03, "mud"));

// ---- Tree houses: three decks joined by plank bridges, a ramp to each
const DECK = 4;
const deck = (x: number, z: number, w: number) => {
  S(box(x, DECK - 0.3, z, w, 0.3, w, "wood"));
  for (const a of [1, -1]) for (const b of [1, -1]) S(box(x + a * (w / 2 - 0.4), 0, z + b * (w / 2 - 0.4), 0.4, DECK - 0.3, 0.4, "wood"));
};
const planks = (a: [number, number], b: [number, number], ra: number, rb: number) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), m = (ra + l - rb) / 2 / l;
  S(box(a[0] + dx * m, DECK - 0.24, a[1] + dz * m, 2.4, 0.21, l - ra - rb, "wood", Math.atan2(dx, dz)));
};
deck(32, -32, 8); deck(44, -14, 7); deck(18, -46, 7);
planks([32, -32], [44, -14], 4, 3.4); planks([32, -32], [18, -46], 4.6, 4);
S(
  ramp(23.8, 0, -32, 2.6, 8.4, DECK, H, "wood"), ramp(44, 0, -6.3, 2.6, 8.4, DECK, Math.PI, "wood"), ramp(10.3, 0, -46, 2.6, 8.4, DECK, H, "wood"),
  box(35.9, DECK, -32, 0.2, 0.9, 7.4, "wood"), box(33.2, DECK, -35.9, 5, 0.9, 0.2, "wood"),
  box(47.4, DECK, -14, 0.2, 0.9, 6.4, "wood"), box(18, DECK, -49.4, 6.4, 0.9, 0.2, "wood"),
  box(44, 7.3, -14, 7.8, 0.35, 7.8, "leaves"), box(18, 7.3, -46, 7.8, 0.35, 7.8, "leaves"),
);
for (const [x, z] of [[44, -14], [18, -46]]) for (const a of [1, -1]) for (const b of [1, -1]) S(box(x + a * 3.1, DECK, z + b * 3.1, 0.24, 3.3, 0.24, "wood"));

// ---- Ruins: a dais behind a gate, broken walls and columns
S(
  box(42, 0, 40, 10, 2, 10, "stone"),
  ramp(34.5, 0, 40, 3.2, 5, 2, H, "stone"), ramp(42, 0, 32.5, 3.2, 5, 2, 0, "stone"), ramp(49.5, 0, 43, 3, 5, 2, -H, "stone"),
  cyl(38.5, 2, 36.5, 0.5, 3, "stone"), cyl(45.5, 2, 36.5, 0.5, 3, "stone"), box(42, 5, 36.5, 8.2, 0.5, 1.2, "stone"),
  cyl(38.5, 2, 43.6, 0.5, 1.2, "stone"), cyl(45.5, 2, 43.6, 0.5, 2.6, "stone"),
  box(37, 0, 50, 8, 2.6, 0.7, "stone"), box(30.5, 0, 48.5, 0.7, 2.2, 5, "stone"), box(50.5, 0, 31.5, 5, 2.6, 0.7, "stone"), box(33.5, 0, 31, 4, 1.2, 0.7, "stone", 0.4),
  cyl(30.5, 0, 36.4, 0.55, 2.4, "stone"), cyl(30.5, 0, 43.4, 0.55, 1.5, "stone"),
);

// ---- Standing stones in the northern and southern clearings
for (const a of [0.35, 1.25, 2.2, 3.6, 5.2]) S(box(Math.sin(a) * 5.2, 0, -40 + Math.cos(a) * 5.2, 1.5, 2.4 + Math.sin(a * 7) * 0.6, 0.8, "stone", a));

// ---- Trees, logs, rocks, mounds, low walls
export const TRUNK_H = 14;
const TREES = [
  [32, -32, 1.1], [44, -14, 1.0], [18, -46, 1.0], // through the decks
  [22, -11, 1.4], [10, -26, 1.2], [-7, -29, 1.3], [23, 14, 1.2], [46, -30, 1.5], [48, -46, 1.3], [29, -3, 1.5],
  [50, 22, 1.3], [24, 47, 1.3], [40, 54, 1.0], [-4, -51, 1.2], [36, 27, 1.1], [37, -46, 1.0],
];
for (const [x, z, r] of TREES) S(cyl(x, 0, z, r, TRUNK_H, "bark"));
/** Fallen trunks are boxes 1 m thick and boulders (x, z, r, h) are drums; the theme wraps both in a rounder shape. */
export const ROCKS = [[16, -20, 1.9, 2.4], [17.8, -18.4, 1.3, 1], [33.5, -20, 1.7, 2], [37, -4.5, 1.6, 1.8], [10, 32.5, 1.8, 2.2], [12.3, 33.7, 1.2, 1], [41, 24, 1.7, 2]];
for (const [x, z, r, h] of ROCKS) S(cyl(x, 0, z, r, h, "stone"));
S(
  box(15, 0, -35, 1, 1, 6, "bark", 0.6), box(51, 0, -7, 1, 1, 5, "bark", 0.3), box(6, 0, 41, 1, 1, 6, "bark", 1.1),
  box(16.5, 0, 20.5, 1, 1, 5, "bark", 0.9), box(48, 0, -22.5, 1, 1, 5, "bark", 1.4), box(-19, 0, -12.5, 1, 1, 5, "bark", 0.5),
);
S(
  ball(47, -12.4, 18.5, 14, "grass"), ball(-4, -12.6, 25.5, 14, "grass"),
  box(20.5, 0, -2.5, 0.7, 1.2, 5, "stone"), box(-15, 0, 26, 5, 1.2, 0.7, "stone", 0.3), box(5, 0, 21.5, 4, 1.2, 0.7, "stone", -0.15), box(28, 0, -50.5, 5, 2.4, 0.7, "stone", 0.2),
);

const both = (...l: Spawn[]): Spawn[] => l.flatMap((s) => [s, face(-s.pos.x, s.pos.y, -s.pos.z)]);
const both3 = (...l: V3[]): V3[] => l.flatMap((p) => [p, v(-p.x, p.y, -p.z)]);
const item = (type: PickupType, x: number, y: number, z: number): Pickup[] => [{ type, pos: v(x, y, z), respawn: type === "health" ? 20 : 25 }, { type, pos: v(-x, y, -z), respawn: type === "health" ? 20 : 25 }];

export const jungle: GameMap = {
  id: "jungle", name: "Lost Jungle", blurb: "Overgrown temple, tree houses, two streams", half: HALF, pieces: P,
  orbit: { r: 47, y: 25, pitch: -0.5 },
  pads: [
    { pos: v(5, 0, 19), r: 0.9, vel: v(0, 15.5, -9), land: v(5, 6.4, 5.5) }, { pos: v(-5, 0, -19), r: 0.9, vel: v(0, 15.5, 9), land: v(-5, 6.4, -5.5) },
    { pos: v(20, 0, -22.5), r: 0.9, vel: v(8.1, 12.6, -6), land: v(30, 4, -30) }, { pos: v(-20, 0, 22.5), r: 0.9, vel: v(-8.1, 12.6, 6), land: v(-30, 4, 30) },
  ],
  playerSpawns: both(
    face(2, 0.05, -47.5), face(31, 0.05, -41), face(52, 0.05, -50), face(52, 0.05, -26), face(24, 0.05, -53), face(46, 0.05, 50.5),
    face(29, 0.05, 53), face(52, 0.05, 27), face(35, 0.05, 19), face(24, 0.05, 1.5), face(6, 0.05, 48), face(46, 4.05, -11.8), face(42, 2.05, 42),
  ),
  teamSpawns: circle(0, 6.45, 0, 5),
  zombieSpawns: both3(
    v(53, 0, -53), v(53, 0, -38), v(53, 0, -18), v(53, 0, 0), v(36, 0, -53), v(9, 0, -53), v(53, 0, 13), v(53, 0, 53), v(34, 0, 53.5), v(20, 0, 53), v(38, 0, -26),
  ),
  pickups: [
    ...item("grenades", 3, 0, 3), ...item("health", 10.9, 3.6, 0), ...item("health", 34.6, 4, -29.5), ...item("grenades", 20, 4, -47.8),
    ...item("health", 42, 2, 39), ...item("grenades", 0, 0, -40), ...item("health", 43, 0, -38), ...item("health", 19, 0, 29),
  ],
  props: [
    ...prop2(PropKind.Crate, 15, 0, 3), ...prop2(PropKind.Crate, 15, 1, 3, 0.3), ...prop2(PropKind.Crate, 16.1, 0, 3.1, 0.1), ...prop2(PropKind.Barrel, 14.2, 0, -3.4),
    ...prop2(PropKind.Crate, 29.4, 0, -29.6), ...prop2(PropKind.Crate, 30.6, 0, -29.5, 0.1), ...prop2(PropKind.SmallCrate, 30, 1, -29.5, 0.3), ...prop2(PropKind.Barrel, 34.6, 0, -34.4),
    ...prop2(PropKind.SmallCrate, 41.6, 4, -11.6), ...prop2(PropKind.SmallCrate, 41.6, 4.6, -11.6, 0.4), ...prop2(PropKind.SmallCrate, 15.8, 4, -48),
    ...prop2(PropKind.MetalCrate, 37.5, 0, 33, 0.3), ...prop2(PropKind.Barrel, 48, 0, 36.8), ...prop2(PropKind.Crate, 34, 0, 46.5), ...prop2(PropKind.Crate, 34, 1, 46.5, 0.4),
    ...prop2(PropKind.Barrel, 5.8, 6.4, -5.8), ...prop2(PropKind.Crate, 10.8, 3.6, -2.4), ...prop2(PropKind.MetalCrate, 9.5, 0, 24.5, 0.2), ...prop2(PropKind.Barrel, 4, 0, -33),
    ...prop2(PropKind.Crate, -3.5, 0, 3.5), ...prop2(PropKind.SmallCrate, -3.5, 1, 3.5, 0.2), ...prop2(PropKind.Barrel, 27, 0, 42.6), ...prop2(PropKind.Crate, 23, 0, -40, 0.5),
  ],
};
