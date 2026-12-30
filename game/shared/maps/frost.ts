// Frost Yard: a frozen pond with a tower in the middle, stone houses and ledges around it, and an
// outer ring with cabins behind a frozen river, a ski jump, a lookout, an ice tunnel, ruins and a hill.
import { box, circle, cyl, face, prop2, ramp, shell, sym, v, type GameMap, type Pad, type Pickup, type PickupType, type Piece, type Spawn } from "../map";
import { PropKind, type V3 } from "../types";

const HALF = 56, H = Math.PI / 2;
const twin = (p: V3): V3 => v(-p.x, p.y, -p.z);
const pads2 = (pos: V3, vel: V3, land: V3): Pad[] => [{ pos, r: 0.9, vel, land }, { pos: twin(pos), r: 0.9, vel: { x: -vel.x, y: vel.y, z: -vel.z }, land: twin(land) }];
const face2 = (x: number, y: number, z: number): Spawn[] => [face(x, y, z), face(-x, y, -z)];
const pick2 = (type: PickupType, x: number, y: number, z: number, respawn = 20): Pickup[] => [{ type, pos: v(x, y, z), respawn }, { type, pos: v(-x, y, -z), respawn }];
const P: Piece[] = shell(HALF, "snow", "stone");

// Centre: frozen pond with a tower standing in it
P.push({ s: "cyl", pos: v(0, 0, 0), r: 12, hh: 0.03, mat: "ice" });
P.push(box(0, 3.1, 0, 11, 0.4, 11, "wood"));
for (const x of [-5, 5]) for (const z of [-5, 5]) P.push(box(x, 0, z, 1, 3.1, 1, "stone"));
P.push(...sym(ramp(9.5, 0, 0, 3.4, 8, 3.5, -H, "wood"))); // from x=13.5 up to x=5.5
P.push(...sym(box(0, 3.5, 5.25, 11, 0.9, 0.5, "stone"))); // parapets along z edges
P.push(...sym(box(5.25, 3.5, 3.85, 0.5, 0.9, 2.3, "stone"), box(5.25, 3.5, -3.85, 0.5, 0.9, 2.3, "stone"))); // gaps for ramps
P.push(box(0, 3.5, 0, 2.4, 1.3, 2.4, "ice"));

// North/south houses with a walkable roof
const house = (z: number) => {
  const wall = "stone", t = 0.4, h = 3.2;
  P.push(...sym(
    box(-4.1, 0, z - 4, 5.8, h, t, wall), box(4.1, 0, z - 4, 5.8, h, t, wall), // front, 2.4 m door
    box(0, 0, z + 4, 14, h, t, wall), // back
    box(-6.8, 0, z - 2.6, t, h, 2.4, wall), box(-6.8, 0, z + 2.6, t, h, 2.4, wall), // left, 2.8 m door
    box(6.8, 0, z, t, 1.1, 7.6, wall), box(6.8, 2.3, z, t, 0.9, 7.6, wall), // right, long window
    box(0, h, z, 14.4, 0.4, 8.8, "wood"), // roof
    box(-4.6, 3.6, z - 4.2, 5, 0.8, 0.4, "wood"), box(4.6, 3.6, z - 4.2, 5, 0.8, 0.4, "wood"),
    ramp(11.2, 0, z + 2.6, 2.8, 8, 3.6, -H, "wood"), // outside ramp to the roof
  ));
};
house(24);

// East/west raised ledges
P.push(...sym(
  box(29, 0, 0, 5, 2.2, 18, "stone"),
  ramp(29, 0, 11.75, 4, 5.5, 2.2, Math.PI, "stone"),
  ramp(29, 0, -11.75, 4, 5.5, 2.2, 0, "stone"),
  box(26.7, 2.2, 5.5, 0.4, 0.9, 5, "stone"), box(26.7, 2.2, -5.5, 0.4, 0.9, 5, "stone"),
));

// Cover
P.push(...sym(
  box(17, 0, 9, 5, 1.3, 0.6, "stone", 0.5), box(17, 0, -9, 5, 1.3, 0.6, "stone", -0.5),
  box(20, 0, 0, 0.8, 2.4, 4, "ice"),
  box(-17, 0, 14, 1.2, 3.4, 1.2, "ice", 0.4), box(17, 0, 15, 1.2, 3.0, 1.2, "ice", 0.9),
  box(8, 0, 14.5, 3, 1.1, 0.7, "wood"), box(-7, 0, 13.5, 3, 1.1, 0.7, "wood", 0.3),
  box(26, 0, 23, 4, 2.8, 0.6, "stone"), box(28, 0, 25, 0.6, 2.8, 3.4, "stone"),
  box(-25, 0, 24, 6, 0.35, 6, "wood"), box(-25, 0.35, 24, 3.4, 0.35, 3.4, "wood"), // low two-step stage
));
P.push(...sym(
  { s: "ball", pos: v(23, -7.6, 30.5), r: 9, mat: "snow" }, // gentle mounds, 1.4 m high
  { s: "ball", pos: v(-15.5, -5, 31), r: 6, mat: "snow" },
  { s: "ball", pos: v(-32, -6.2, 18), r: 7.4, mat: "snow" },
));

// ---- Outer ring. Everything is written for one side; sym() adds the other.

// Frozen river, crossed by a footbridge from the roof of the house
P.push(...sym(
  box(0, -0.46, 40, 66, 0.5, 5, "ice"),
  box(0, 3.2, 35.95, 3.4, 0.4, 15.1, "wood"), // z 28.4 .. 43.5, flush with the roof
  box(1.55, 3.6, 32.2, 0.3, 0.9, 5, "wood"), box(-1.55, 3.6, 32.2, 0.3, 0.9, 5, "wood"),
  box(1.55, 3.6, 40.6, 0.3, 0.9, 4.6, "wood"), box(-1.55, 3.6, 40.6, 0.3, 0.9, 4.6, "wood"),
  box(0, 0, 36.6, 3, 3.2, 0.7, "stone"), // pier
  ramp(0, 0, 47.5, 3.4, 8, 3.6, Math.PI, "wood"),
  cyl(9, 0, 40.4, 0.8, 2.7, "ice"), cyl(-10, 0, 39.4, 0.7, 2.5, "ice"), cyl(-23, 0, 40.8, 0.9, 3, "ice"), cyl(22, 0, 39.6, 0.8, 2.6, "ice"),
  box(11, 0, 35.3, 5, 1.3, 0.7, "stone"), box(-26, 0, 35.8, 4.4, 2.6, 0.7, "stone"), box(30, 0, 35.6, 3.4, 2.4, 0.7, "ice"),
));

// Cabins: door to the river, a second one in the side, a flat roof to walk on
const cabin = (x: number, z: number, side: 1 | -1) => {
  const t = 0.4, h = 3.2, w = "wood", tint = "#d9a58c", d = side * 3.8;
  P.push(...sym(
    box(x - 2.6, 0, z - 3.3, 2.8, h, t, w, 0, tint), box(x + 2.6, 0, z - 3.3, 2.8, h, t, w, 0, tint), // front, 2.4 m door
    box(x, 0, z + 3.3, 8, h, t, w, 0, tint), // back
    box(x + d, 0, z - 2.15, t, h, 1.9, w, 0, tint), box(x + d, 0, z + 2.2, t, h, 1.8, w, 0, tint), // side door, 2.5 m
    box(x - d, 0, z, t, 1.1, 6.2, w, 0, tint), box(x - d, 2.3, z, t, 0.9, 6.2, w, 0, tint), // long window
    box(x, h, z, 8.4, 0.4, 7.4, w),
  ));
};
cabin(14, 50, 1); cabin(26, 49, -1); cabin(-14, 49, 1);
P.push(...sym(
  ramp(5.8, 0, 50, 2.8, 8, 3.6, H, "wood"), ramp(34.2, 0, 50.5, 2.8, 8, 3.6, -H, "wood"), ramp(-5.8, 0, 50, 2.8, 8, 3.6, -H, "wood"),
  box(20, 3.2, 49.5, 3.6, 0.4, 2.6, "wood"), // plank between two roofs
  box(16.5, 3.6, 46.7, 3, 0.8, 0.4, "wood"), box(26, 3.6, 45.6, 4, 0.8, 0.4, "wood"), box(-15.5, 3.6, 45.6, 4, 0.8, 0.4, "wood"),
  box(-24, 0, 50.2, 3, 1.2, 0.8, "stone", 0.5),
));

// Lookout: two stone terraces
P.push(...sym(
  box(46, 0, 46, 12, 2.4, 12, "stone"), box(49, 2.4, 49, 6, 2.2, 6, "stone"),
  ramp(36.75, 0, 43, 3, 6.5, 2.4, H, "stone"), ramp(43, 0, 36.75, 3, 6.5, 2.4, 0, "stone"),
  ramp(43.2, 2.4, 50.4, 2.6, 5.6, 2.2, H, "wood"), ramp(50.4, 2.4, 43.2, 2.6, 5.6, 2.2, 0, "wood"),
  box(51.8, 4.6, 49, 0.4, 0.9, 6, "stone"), box(48.8, 4.6, 51.8, 5.6, 0.9, 0.4, "stone"), box(47, 4.6, 47, 1, 1.6, 1, "ice"),
  box(45.5, 2.4, 41, 2.6, 1.2, 0.5, "stone"),
));

// Ski jump: climb the snow path, slide down the ice, fly off the kicker
P.push(...sym(
  box(-53, 0, 38.5, 6, 3, 5, "stone"), ramp(-46.25, 0, 38.5, 3, 7.5, 3, -H, "snow"),
  box(-53, 0, 44.5, 6, 3, 7, "stone"), ramp(-53, 3, 44.5, 6, 7, 3, 0, "snow"),
  box(-52, 0, 52, 8, 6, 8, "stone"),
  ramp(-40.5, 0, 53.8, 4.4, 15, 6, -H, "ice"), ramp(-29.5, 0, 53.8, 4.4, 5, 1.3, H, "snow"),
  box(-49, 6, 50, 0.4, 0.9, 3.4, "wood"),
  cyl(-37, 0, 46.5, 0.7, 2.8, "ice"), box(-33.5, 0, 44, 0.7, 1.3, 3.4, "stone"),
));

// Ice tunnel with a snowed-in roof
P.push(...sym(
  box(43.5, 0, -6.3, 1, 3.2, 9.4, "ice"), box(43.5, 0, 6.3, 1, 3.2, 9.4, "ice"),
  box(48.5, 0, -3, 1, 3.2, 16, "ice"), box(48.5, 0, 9.5, 1, 3.2, 3, "ice"),
  box(46, 3.2, 0, 6, 0.5, 22, "snow"),
  box(50.5, 0, -8, 3, 3.7, 4, "stone"), ramp(50.5, 0, -1.75, 3, 8.5, 3.7, Math.PI, "stone"),
  box(41.5, 0, 8, 3, 3.7, 4, "stone"), ramp(41.5, 0, 14.25, 3, 8.5, 3.7, Math.PI, "stone"),
  box(45, 3.7, 3, 2, 1.2, 0.8, "ice"), box(47.4, 3.7, -3, 2, 1.2, 0.8, "ice"),
  box(37, 0, -10.5, 0.8, 2.4, 4, "ice"), box(37.2, 0, 5.5, 0.8, 1.3, 4, "stone"),
));

// Ruins
P.push(...sym(
  box(47.5, 0, 20.5, 5, 2.7, 0.7, "stone"), box(53, 0, 25, 0.7, 3.1, 6, "stone"), box(45, 0, 29.5, 6, 1.3, 0.7, "stone"),
  box(37.4, 0, 23.5, 0.7, 2.7, 5, "stone"), box(37, 0, 31, 2.6, 1.3, 0.7, "stone", 0.5),
  cyl(42, 0, 24, 0.6, 3.4, "stone"), cyl(48.5, 0, 25.5, 0.6, 2.2, "stone"), cyl(50.5, 0, 31.5, 0.6, 3.1, "stone"), cyl(54.2, 0, 31.5, 0.6, 3.1, "stone"),
  box(52.35, 3.1, 31.5, 5.2, 0.6, 1.4, "stone"), // arch
));

// Hill
P.push(...sym(
  { s: "ball", pos: v(45.4, -17, -24), r: 20, mat: "snow" },
  box(45.4, 2.6, -24.5, 3.4, 1.5, 0.8, "stone", 0.3), box(39.8, 0.9, -20.5, 1.2, 3, 1.2, "ice", 0.4), box(50.5, 0.9, -28, 1.2, 3.2, 1.2, "ice", 0.8),
));

export const frost: GameMap = {
  id: "frost", name: "Frost Yard", blurb: "Frozen pond, watchtower, stone houses", half: HALF, pieces: P,
  orbit: { r: 44, y: 17, pitch: -0.34 },
  pads: [
    { pos: v(0, 0.03, 10.4), r: 0.9, vel: v(0, 12, -6.2), land: v(0, 3.5, 3) }, { pos: v(0, 0.03, -10.4), r: 0.9, vel: v(0, 12, 6.2), land: v(0, 3.5, -3) },
    { pos: v(22.6, 0, 6), r: 0.9, vel: v(6.4, 10.5, 0), land: v(30, 2.2, 6) }, { pos: v(-22.6, 0, -6), r: 0.9, vel: v(-6.4, 10.5, 0), land: v(-30, 2.2, -6) },
    ...pads2(v(36.5, 0, 36.5), v(6.2, 11, 6.2), v(44, 2.4, 44)), // lookout
    ...pads2(v(-42, 0, 45), v(-6.57, 15, 4.15), v(-51.5, 6, 51)), // ski jump
    ...pads2(v(39, 0, -5), v(5.92, 12, 0), v(46, 3.7, -5)), // tunnel roof
    ...pads2(v(-24, 0, 46), v(8.33, 12, 2.5), v(-14, 3.6, 49)), // cabin roof
  ],
  playerSpawns: [
  face(0, 0.05, 25), face(0, 0.05, -25), face(33, 0.05, 28), face(-33, 0.05, -28), face(-33, 0.05, 28), face(33, 0.05, -28),
  face(29, 2.25, 0), face(-29, 2.25, 0), face(14, 0.05, 20), face(-14, 0.05, -20), face(-12, 0.05, 20), face(12, 0.05, -20),
  face(33.5, 0.05, 14), face(-33.5, 0.05, -14), face(18, 0.05, 4.5), face(-18, 0.05, -4.5),
  ...face2(46, 0.05, 0), ...face2(48, 2.45, 45), ...face2(14, 0.05, 50), ...face2(-14, 0.05, 49), ...face2(-30, 0.05, 47), ...face2(45, 0.05, 26),
],
  teamSpawns: circle(0, 3.55, 0, 3.2),
  zombieSpawns: [
  v(34, 0, 34), v(-34, 0, 34), v(34, 0, -34), v(-34, 0, -34), v(0, 0, 33), v(0, 0, -33), v(33.8, 0, 0), v(-33.8, 0, 0),
  v(17, 0, 33.5), v(-17, 0, -33.5), v(-22, 0, 33.5), v(22, 0, -33.5),
  v(54, 0, 14), v(-54, 0, -14), v(54, 0, -12.5), v(-54, 0, 12.5), v(20, 0, 54), v(-20, 0, -54), v(-22.5, 0, 54), v(22.5, 0, -54),
  v(39.5, 0, 54), v(-39.5, 0, -54),
],
  pickups: [
  { type: "health", pos: v(0, 0, 22), respawn: 20 }, { type: "health", pos: v(0, 0, -22), respawn: 20 },
  { type: "health", pos: v(29, 2.2, 4), respawn: 20 }, { type: "health", pos: v(-29, 2.2, -4), respawn: 20 },
  { type: "grenades", pos: v(0, 3.6, 24), respawn: 25 }, { type: "grenades", pos: v(0, 3.6, -24), respawn: 25 },
  { type: "grenades", pos: v(3.4, 3.5, 0), respawn: 25 }, { type: "health", pos: v(-3.4, 3.5, 0), respawn: 25 },
  ...pick2("health", 49, 4.6, 49), ...pick2("grenades", -53, 6, 52, 25), ...pick2("health", 26, 0, 49), ...pick2("grenades", 46, 3.7, 0, 25), ...pick2("health", 51, 0, 24),
],
  props: [
...prop2(PropKind.Crate, 14.5, 0, -4), ...prop2(PropKind.Crate, 14.5, 1.0, -4, 0.3), ...prop2(PropKind.Crate, 15.6, 0, -4.1, 0.1),
...prop2(PropKind.Crate, 4.5, 0, 22, 0.2), ...prop2(PropKind.SmallCrate, 4.4, 1.0, 22), ...prop2(PropKind.Crate, -5, 0, 26),
...prop2(PropKind.SmallCrate, 31, 2.2, 7), ...prop2(PropKind.SmallCrate, 30.2, 2.2, 7.1, 0.4), ...prop2(PropKind.SmallCrate, 30.6, 2.8, 7, 0.2),
...prop2(PropKind.MetalCrate, 22, 0, -14, 0.4), ...prop2(PropKind.MetalCrate, -9, 0, 17.5, 0.1),
...prop2(PropKind.Barrel, 13, 0, 11.5), ...prop2(PropKind.Barrel, 20.6, 0, -13), ...prop2(PropKind.Barrel, 25.3, 0, 21.5), ...prop2(PropKind.Barrel, 3.8, 3.5, 3.8),
...prop2(PropKind.IceBall, 4, 0.03, 7.6), ...prop2(PropKind.IceBall, 8.6, 0.03, 4), ...prop2(PropKind.IceBall, 24, 0, -29),
...prop2(PropKind.Crate, 11.6, 0, 52), ...prop2(PropKind.SmallCrate, 11.6, 1, 52, 0.3), ...prop2(PropKind.Barrel, 20, 0, 47), ...prop2(PropKind.Crate, -16.6, 0, 51.4, 0.1),
...prop2(PropKind.IceBall, 15, 0.04, 40), ...prop2(PropKind.IceBall, -17, 0.04, 40.5), ...prop2(PropKind.Barrel, 41.4, 2.4, 47.4), ...prop2(PropKind.MetalCrate, 44.8, 0, 9, 0.1),
...prop2(PropKind.Barrel, 40, 0, 20.8), ...prop2(PropKind.Crate, 50, 0, 28.4, 0.4), ...prop2(PropKind.Barrel, -31.5, 0, 49, 0),
  ],
};
