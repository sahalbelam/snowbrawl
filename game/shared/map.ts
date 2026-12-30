// The arena as plain data. The server and client build colliders from it (world.ts), and the
// client builds meshes from the same list, so what you see is exactly what you collide with.
import type { V3 } from "./types";
import { PropKind } from "./types";

export type Mat = "snow" | "ice" | "stone" | "wood" | "metal" | "clip";
export interface MatDef {
  grip: number; // player traction, 1 = full, ice is slippery
  friction: number; restitution: number; // rigid body contact
  ricochet: boolean;
}
export const MATS: Record<Mat, MatDef> = {
  snow: { grip: 1, friction: 0.8, restitution: 0.05, ricochet: false },
  ice: { grip: 0.09, friction: 0.03, restitution: 0.15, ricochet: true },
  stone: { grip: 1, friction: 0.7, restitution: 0.25, ricochet: true },
  wood: { grip: 1, friction: 0.6, restitution: 0.2, ricochet: false },
  metal: { grip: 0.9, friction: 0.45, restitution: 0.3, ricochet: true },
  clip: { grip: 1, friction: 0.2, restitution: 0.4, ricochet: false }, // invisible, stops bodies but not bullets
};

/** Every piece is convex. `pos` is the CENTRE, except for ramps where it is the centre of the bottom face. */
export type Piece =
  | { s: "box"; pos: V3; half: V3; yaw: number; mat: Mat; tint?: string }
  | { s: "cyl"; pos: V3; r: number; hh: number; mat: Mat; tint?: string }
  /** Wedge: bottom rectangle w (local x) by l (local z); height goes 0 -> h from local -z to +z. */
  | { s: "ramp"; pos: V3; w: number; l: number; h: number; yaw: number; mat: Mat; tint?: string }
  /** Sphere, usually mostly buried, for smooth snow mounds. */
  | { s: "ball"; pos: V3; r: number; mat: Mat; tint?: string };

export const ARENA = 36; // half size

const P: Piece[] = [];
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
/** Box from its bottom centre and full size. */
const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat, yaw = 0, tint?: string) =>
  ({ s: "box", pos: v(x, y + h / 2, z), half: v(w / 2, h / 2, d / 2), yaw, mat, tint }) as Piece;
const ramp = (x: number, y: number, z: number, w: number, l: number, h: number, yaw: number, mat: Mat, tint?: string) =>
  ({ s: "ramp", pos: v(x, y, z), w, l, h, yaw, mat, tint }) as Piece;
/** Add a piece and its copy rotated 180 degrees about the centre: a fair map for both sides. */
const sym = (...ps: Piece[]) => {
  for (const p of ps) {
    P.push(p);
    const q = structuredClone(p);
    q.pos.x = -q.pos.x; q.pos.z = -q.pos.z;
    if ("yaw" in q) q.yaw += Math.PI;
    P.push(q);
  }
};
const H = Math.PI / 2;

// Ground and borders
P.push(box(0, -2, 0, 80, 2, 80, "snow"));
for (const s of [1, -1]) {
  P.push(box(s * 36.5, 0, 0, 1, 4, 74, "stone"), box(0, 0, s * 36.5, 74, 4, 1, "stone"));
  P.push(box(s * 36.5, 4, 0, 1, 26, 74, "clip"), box(0, 4, s * 36.5, 74, 26, 1, "clip"));
}

// Centre: frozen pond with a tower standing in it
P.push({ s: "cyl", pos: v(0, 0, 0), r: 12, hh: 0.03, mat: "ice" });
P.push(box(0, 3.1, 0, 11, 0.4, 11, "wood"));
for (const x of [-5, 5]) for (const z of [-5, 5]) P.push(box(x, 0, z, 1, 3.1, 1, "stone"));
sym(ramp(9.5, 0, 0, 3.4, 8, 3.5, -H, "wood")); // from x=13.5 up to x=5.5
sym(box(0, 3.5, 5.25, 11, 0.9, 0.5, "stone")); // parapets along z edges
sym(box(5.25, 3.5, 3.85, 0.5, 0.9, 2.3, "stone"), box(5.25, 3.5, -3.85, 0.5, 0.9, 2.3, "stone")); // gaps for ramps
P.push(box(0, 3.5, 0, 2.4, 1.3, 2.4, "ice"));

// North/south houses with a walkable roof
const house = (z: number) => {
  const wall = "stone", t = 0.4, h = 3.2;
  sym(
    box(-4.1, 0, z - 4, 5.8, h, t, wall), box(4.1, 0, z - 4, 5.8, h, t, wall), // front, 2.4 m door
    box(0, 0, z + 4, 14, h, t, wall), // back
    box(-6.8, 0, z - 2.6, t, h, 2.4, wall), box(-6.8, 0, z + 2.6, t, h, 2.4, wall), // left, 2.8 m door
    box(6.8, 0, z, t, 1.1, 7.6, wall), box(6.8, 2.3, z, t, 0.9, 7.6, wall), // right, long window
    box(0, h, z, 14.4, 0.4, 8.8, "wood"), // roof
    box(-4.6, 3.6, z - 4.2, 5, 0.8, 0.4, "wood"), box(4.6, 3.6, z - 4.2, 5, 0.8, 0.4, "wood"),
    ramp(11.2, 0, z + 2.6, 2.8, 8, 3.6, -H, "wood"), // outside ramp to the roof
  );
};
house(24);

// East/west raised ledges
sym(
  box(29, 0, 0, 5, 2.2, 18, "stone"),
  ramp(29, 0, 11.75, 4, 5.5, 2.2, Math.PI, "stone"),
  ramp(29, 0, -11.75, 4, 5.5, 2.2, 0, "stone"),
  box(26.7, 2.2, 5.5, 0.4, 0.9, 5, "stone"), box(26.7, 2.2, -5.5, 0.4, 0.9, 5, "stone"),
);

// Cover
sym(
  box(17, 0, 9, 5, 1.3, 0.6, "stone", 0.5), box(17, 0, -9, 5, 1.3, 0.6, "stone", -0.5),
  box(20, 0, 0, 0.8, 2.4, 4, "ice"),
  box(-17, 0, 14, 1.2, 3.4, 1.2, "ice", 0.4), box(17, 0, 15, 1.2, 3.0, 1.2, "ice", 0.9),
  box(8, 0, 14.5, 3, 1.1, 0.7, "wood"), box(-7, 0, 13.5, 3, 1.1, 0.7, "wood", 0.3),
  box(26, 0, 23, 4, 2.8, 0.6, "stone"), box(28, 0, 25, 0.6, 2.8, 3.4, "stone"),
  box(-25, 0, 24, 6, 0.35, 6, "wood"), box(-25, 0.35, 24, 3.4, 0.35, 3.4, "wood"), // low two-step stage
);
sym(
  { s: "ball", pos: v(23, -7.6, 30.5), r: 9, mat: "snow" }, // gentle mounds, 1.4 m high
  { s: "ball", pos: v(-15.5, -5, 31), r: 6, mat: "snow" },
  { s: "ball", pos: v(-32, -6.2, 18), r: 7.4, mat: "snow" },
);

export const PIECES: readonly Piece[] = P;

/** Launch pads: touching one while grounded sets the velocity. */
export interface Pad { pos: V3; r: number; vel: V3 }
export const PADS: Pad[] = [
  { pos: v(0, 0.03, 10.4), r: 0.9, vel: v(0, 12, -6.2) }, { pos: v(0, 0.03, -10.4), r: 0.9, vel: v(0, 12, 6.2) },
  { pos: v(22.6, 0, 6), r: 0.9, vel: v(6.4, 10.5, 0) }, { pos: v(-22.6, 0, -6), r: 0.9, vel: v(-6.4, 10.5, 0) },
];

export interface Spawn { pos: V3; yaw: number }
const face = (x: number, y: number, z: number): Spawn => ({ pos: v(x, y, z), yaw: Math.atan2(x, z) }); // looks at the centre
export const PLAYER_SPAWNS: Spawn[] = [
  face(0, 0.05, 25), face(0, 0.05, -25), face(33, 0.05, 28), face(-33, 0.05, -28), face(-33, 0.05, 28), face(33, 0.05, -28),
  face(29, 2.25, 0), face(-29, 2.25, 0), face(14, 0.05, 20), face(-14, 0.05, -20), face(-12, 0.05, 20), face(12, 0.05, -20),
  face(33.5, 0.05, 14), face(-33.5, 0.05, -14), face(18, 0.05, 4.5), face(-18, 0.05, -4.5),
];
/** Zombie mode: players start together around the tower. */
export const TEAM_SPAWNS: Spawn[] = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2;
  return { pos: v(Math.cos(a) * 3.2, 3.55, Math.sin(a) * 3.2), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) };
});
export const ZOMBIE_SPAWNS: V3[] = [
  v(34, 0, 34), v(-34, 0, 34), v(34, 0, -34), v(-34, 0, -34), v(0, 0, 33), v(0, 0, -33), v(33.8, 0, 0), v(-33.8, 0, 0),
  v(17, 0, 33.5), v(-17, 0, -33.5), v(-22, 0, 33.5), v(22, 0, -33.5),
];

export type PickupType = "health" | "grenades";
export interface Pickup { type: PickupType; pos: V3; respawn: number }
export const PICKUPS: Pickup[] = [
  { type: "health", pos: v(0, 0, 22), respawn: 20 }, { type: "health", pos: v(0, 0, -22), respawn: 20 },
  { type: "health", pos: v(29, 2.2, 4), respawn: 20 }, { type: "health", pos: v(-29, 2.2, -4), respawn: 20 },
  { type: "grenades", pos: v(0, 3.6, 24), respawn: 25 }, { type: "grenades", pos: v(0, 3.6, -24), respawn: 25 },
  { type: "grenades", pos: v(3.4, 3.5, 0), respawn: 25 }, { type: "health", pos: v(-3.4, 3.5, 0), respawn: 25 },
];

export interface PropSpawn { kind: PropKind; pos: V3; yaw: number }
const props: PropSpawn[] = [];
const prop2 = (kind: PropKind, x: number, y: number, z: number, yaw = 0) => {
  props.push({ kind, pos: v(x, y, z), yaw }, { kind, pos: v(-x, y, -z), yaw: yaw + Math.PI });
};
// y is the bottom of the prop
prop2(PropKind.Crate, 14.5, 0, -4); prop2(PropKind.Crate, 14.5, 1.0, -4, 0.3); prop2(PropKind.Crate, 15.6, 0, -4.1, 0.1);
prop2(PropKind.Crate, 4.5, 0, 22, 0.2); prop2(PropKind.SmallCrate, 4.4, 1.0, 22); prop2(PropKind.Crate, -5, 0, 26);
prop2(PropKind.SmallCrate, 31, 2.2, 7); prop2(PropKind.SmallCrate, 30.2, 2.2, 7.1, 0.4); prop2(PropKind.SmallCrate, 30.6, 2.8, 7, 0.2);
prop2(PropKind.MetalCrate, 22, 0, -14, 0.4); prop2(PropKind.MetalCrate, -9, 0, 17.5, 0.1);
prop2(PropKind.Barrel, 13, 0, 11.5); prop2(PropKind.Barrel, 20.6, 0, -13); prop2(PropKind.Barrel, 25.3, 0, 21.5); prop2(PropKind.Barrel, 3.8, 3.5, 3.8);
prop2(PropKind.IceBall, 4, 0.03, 7.6); prop2(PropKind.IceBall, 8.6, 0.03, 4); prop2(PropKind.IceBall, 24, 0, -29);
export const PROP_SPAWNS: readonly PropSpawn[] = props;
