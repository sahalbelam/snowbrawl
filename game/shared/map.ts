// Building blocks for arenas. A map is plain data (see maps/): the server and client build colliders
// from it (world.ts) and the client builds meshes from the same list, so what you see is what you hit.
import type { PropKind, V3 } from "./types";

export type Mat =
  | "snow" | "ice" | "stone" | "wood" | "metal" | "grass" | "dirt" | "mud" | "water" | "bark" | "leaves"
  | "asphalt" | "concrete" | "brick" | "glass" | "clip";
export interface MatDef {
  grip: number; // player traction, 1 = full, ice is slippery
  friction: number; restitution: number; // rigid body contact
  ricochet: boolean;
  step: "step" | "stepIce" | "stepSoft" | "stepHard" | "stepWater"; // footstep sound
}
export const MATS: Record<Mat, MatDef> = {
  snow: { grip: 1, friction: 0.8, restitution: 0.05, ricochet: false, step: "step" },
  ice: { grip: 0.09, friction: 0.03, restitution: 0.15, ricochet: true, step: "stepIce" },
  stone: { grip: 1, friction: 0.7, restitution: 0.25, ricochet: true, step: "stepHard" },
  wood: { grip: 1, friction: 0.6, restitution: 0.2, ricochet: false, step: "stepHard" },
  metal: { grip: 0.9, friction: 0.45, restitution: 0.3, ricochet: true, step: "stepHard" },
  grass: { grip: 1, friction: 0.8, restitution: 0.05, ricochet: false, step: "stepSoft" },
  dirt: { grip: 1, friction: 0.8, restitution: 0.05, ricochet: false, step: "stepSoft" },
  mud: { grip: 0.45, friction: 0.5, restitution: 0, ricochet: false, step: "stepWater" },
  water: { grip: 0.6, friction: 0.5, restitution: 0, ricochet: false, step: "stepWater" }, // bed of a shallow stream
  bark: { grip: 1, friction: 0.7, restitution: 0.1, ricochet: false, step: "stepHard" },
  leaves: { grip: 1, friction: 0.8, restitution: 0.02, ricochet: false, step: "stepSoft" }, // thatch, hedges
  asphalt: { grip: 1, friction: 0.8, restitution: 0.2, ricochet: true, step: "stepHard" },
  concrete: { grip: 1, friction: 0.7, restitution: 0.25, ricochet: true, step: "stepHard" },
  brick: { grip: 1, friction: 0.7, restitution: 0.2, ricochet: true, step: "stepHard" },
  glass: { grip: 0.7, friction: 0.3, restitution: 0.3, ricochet: true, step: "stepHard" },
  clip: { grip: 1, friction: 0.2, restitution: 0.4, ricochet: false, step: "step" }, // invisible, stops bodies but not bullets
};

/** Every piece is convex. `pos` is the CENTRE, except for ramps where it is the centre of the bottom face. */
export type Piece =
  | { s: "box"; pos: V3; half: V3; yaw: number; mat: Mat; tint?: string }
  | { s: "cyl"; pos: V3; r: number; hh: number; mat: Mat; tint?: string }
  /** Wedge: bottom rectangle w (local x) by l (local z); height goes 0 -> h from local -z to +z. */
  | { s: "ramp"; pos: V3; w: number; l: number; h: number; yaw: number; mat: Mat; tint?: string }
  /** Sphere, usually mostly buried, for smooth mounds. */
  | { s: "ball"; pos: V3; r: number; mat: Mat; tint?: string };

/** Launch pads: touching one while grounded sets the velocity. `land` = where a jump without steering ends (checked by tests). */
export interface Pad { pos: V3; r: number; vel: V3; land: V3 }
export interface Spawn { pos: V3; yaw: number }
export type PickupType = "health" | "grenades";
export interface Pickup { type: PickupType; pos: V3; respawn: number }
export interface PropSpawn { kind: PropKind; pos: V3; yaw: number } // y is the bottom of the prop

export type MapId = "frost" | "jungle" | "city";
export interface GameMap {
  id: MapId; name: string; blurb: string;
  half: number; // the playable square is -half..half in x and z
  pieces: readonly Piece[];
  pads: readonly Pad[];
  playerSpawns: readonly Spawn[]; // free for all
  teamSpawns: readonly Spawn[]; // zombie mode: the team starts together
  zombieSpawns: readonly V3[];
  pickups: readonly Pickup[];
  props: readonly PropSpawn[];
  orbit: { r: number; y: number; pitch: number }; // camera behind the lobby
}

export const v = (x: number, y: number, z: number): V3 => ({ x, y, z });
/** Box from its bottom centre and full size. */
export const box = (x: number, y: number, z: number, w: number, h: number, d: number, mat: Mat, yaw = 0, tint?: string): Piece =>
  ({ s: "box", pos: v(x, y + h / 2, z), half: v(w / 2, h / 2, d / 2), yaw, mat, tint });
/** Wedge from its bottom centre; yaw 0 rises towards +z, -PI/2 towards -x, PI towards -z, PI/2 towards +x. */
export const ramp = (x: number, y: number, z: number, w: number, l: number, h: number, yaw: number, mat: Mat, tint?: string): Piece =>
  ({ s: "ramp", pos: v(x, y, z), w, l, h, yaw, mat, tint });
/** Upright cylinder from its bottom centre. */
export const cyl = (x: number, y: number, z: number, r: number, h: number, mat: Mat, tint?: string): Piece =>
  ({ s: "cyl", pos: v(x, y + h / 2, z), r, hh: h / 2, mat, tint });
/** Pieces plus copies rotated 180 degrees about the centre: fair for both sides. */
export const sym = (...ps: Piece[]): Piece[] => ps.flatMap((p) => {
  const q = structuredClone(p);
  q.pos.x = -q.pos.x; q.pos.z = -q.pos.z;
  if ("yaw" in q) q.yaw += Math.PI;
  return [p, q];
});
/** Ground slab (top at y = 0) and the wall around the arena, with invisible walls above it. */
export const shell = (half: number, floor: Mat, wall: Mat, height = 4): Piece[] => {
  const o: Piece[] = [box(0, -2, 0, half * 2 + 8, 2, half * 2 + 8, floor)];
  for (const s of [1, -1]) o.push(
    box(s * (half + 0.5), 0, 0, 1, height, half * 2 + 2, wall), box(0, 0, s * (half + 0.5), half * 2 + 2, height, 1, wall),
    box(s * (half + 0.5), height, 0, 1, 30, half * 2 + 2, "clip"), box(0, height, s * (half + 0.5), half * 2 + 2, 30, 1, "clip"),
  );
  return o;
};
/** Spawn that looks at the centre of the map. */
export const face = (x: number, y: number, z: number): Spawn => ({ pos: v(x, y, z), yaw: Math.atan2(x, z) });
/** n team spawns on a circle, looking outwards. */
export const circle = (x: number, y: number, z: number, r: number, n = 8): Spawn[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return { pos: v(x + Math.cos(a) * r, y, z + Math.sin(a) * r), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) };
});
/** A prop and its rotated twin. */
export const prop2 = (kind: PropKind, x: number, y: number, z: number, yaw = 0): PropSpawn[] =>
  [{ kind, pos: v(x, y, z), yaw }, { kind, pos: v(-x, y, -z), yaw: yaw + Math.PI }];
