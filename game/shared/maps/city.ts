// Neon District: a downtown block at night. A plaza with a fountain, a street cross, and in each
// quarter two buildings and a yard. Upper floors sit at 3.4 m and roofs at 6.8 m everywhere, so
// bridges link neighbouring buildings. Everything has a twin rotated by 180 degrees.
import { box, cyl, prop2, ramp, shell, sym, v, type GameMap, type Mat, type Pickup, type Piece, type Spawn } from "../map";
import { PropKind, type V3 } from "../types";

const HALF = 56, H = Math.PI / 2, KERB = 0.12, L1 = 3.4, L2 = 6.8, T = 0.3; // T: wall thickness
const DECK = 0.2, W = L1 - DECK; // slab thickness and storey height: a brute (2.64 m) must fit with a step to spare
const P: Piece[] = shell(HALF, "asphalt", "concrete", 5);
const add = (...p: Piece[]) => { P.push(...sym(...p)); };

// ---- extra data for the theme (decoration only, never collides) ----
/** Vertical outside wall: centre x/z, yaw = direction of the outward normal (local +z), y range, width. */
export interface Facade { x: number; z: number; yaw: number; w: number; y0: number; y1: number; style: "shop" | "house" | "tower" }
export interface Car { x: number; z: number; yaw: number; kind: "car" | "van" | "bus"; tint: string }
export interface Lamp { x: number; z: number; y: number; yaw: number; color: string }
export interface Sign { x: number; y: number; z: number; yaw: number; w: number; h: number; kind: string; color: string; color2: string }
/** Strip light under a ceiling (y = ceiling). */
export interface Tube { x: number; y: number; z: number; len: number; yaw: number; color: string; floor: number }
/** Middle of a doorway's outer edge at floor height. */
export interface Door { x: number; z: number; y: number; yaw: number; w: number }
export const cityDoors: Door[] = [], cityFacades: Facade[] = [], cityCars: Car[] = [], cityLamps: Lamp[] = [], citySigns: Sign[] = [], cityTubes: Tube[] = [];
const twin = <T extends { x: number; z: number; yaw: number }>(to: T[], ...a: T[]) => { for (const o of a) to.push(o, { ...o, x: -o.x, z: -o.z, yaw: o.yaw + Math.PI }); };

// ---- walls with openings ----
interface Op { at: number; w: number; lo?: number; hi?: number } // centre and width along the wall; lo/hi above the wall's foot, default open up to the ceiling
const door = (at: number, w = 2.6): Op => ({ at, w });
const win = (at: number, w: number, hi?: number): Op => ({ at, w, lo: 1.15, hi });
/** Wall along x (axis "x", at z = c) or along z (axis "z", at x = c) from a to b. out = side of the street, +1 or -1. */
function wall(axis: "x" | "z", c: number, a: number, b: number, y: number, h: number, out: 1 | -1, mat: Mat, tint: string, ops: Op[] = [], style: Facade["style"] = "house") {
  const put = (p: number, q: number, y0: number, hh: number) => {
    const m = (p + q) / 2, l = q - p;
    add(axis === "x" ? box(m, y0, c, l, hh, T, mat, 0, tint) : box(c, y0, m, T, hh, l, mat, 0, tint));
  };
  let from = a;
  for (const o of [...ops].sort((p, q) => p.at - q.at).concat({ at: b + 0.5, w: 1 })) {
    const p = o.at - o.w / 2, q = o.at + o.w / 2;
    if (p > from + 0.01) {
      put(from, p, y, h);
      const m = (from + p) / 2, w = p - from, n = c + out * (T / 2);
      twin(cityFacades, axis === "x" ? { x: m, z: n, yaw: out > 0 ? 0 : Math.PI, w, y0: y, y1: y + h, style } : { x: n, z: m, yaw: out * H, w, y0: y, y1: y + h, style });
    }
    from = q;
    if (q > b) break;
    if (o.lo) put(p, q, y, o.lo);
    else { const n = c + out * (T / 2), f = y || KERB; twin(cityDoors, axis === "x" ? { x: o.at, z: n, y: f, yaw: out > 0 ? 0 : Math.PI, w: o.w } : { x: n, z: o.at, y: f, yaw: out * H, w: o.w }); }
    if (o.hi) put(p, q, y + o.hi, h - o.hi);
  }
}
/** Floor slab with its top at `top`, minus one rectangular hole. */
function slab(x0: number, x1: number, z0: number, z1: number, top: number, mat: Mat, tint: string, hole?: [number, number, number, number], t = DECK) {
  const r = (a: number, b: number, c: number, d: number) => { if (b - a > 0.02 && d - c > 0.02) add(box((a + b) / 2, top - t, (c + d) / 2, b - a, t, d - c, mat, 0, tint)); };
  if (!hole) return r(x0, x1, z0, z1);
  const [a, b, c, d] = hole;
  r(x0, x1, z0, c); r(x0, x1, d, z1); r(x0, a, c, d); r(b, x1, c, d);
}
/** Parapet segments 0.9 m high along a roof edge. */
const rail = (axis: "x" | "z", c: number, y: number, mat: Mat, tint: string, ...segs: [number, number][]) => {
  for (const [a, b] of segs) add(axis === "x" ? box((a + b) / 2, y, c, b - a, 0.9, 0.25, mat, 0, tint) : box(c, y, (a + b) / 2, 0.25, 0.9, b - a, mat, 0, tint));
};

// ---- ground ----
const pave = (x0: number, x1: number, z0: number, z1: number) => add(box((x0 + x1) / 2, -0.3, (z0 + z1) / 2, x1 - x0, 0.3 + KERB, z1 - z0, "stone"));
P.push(box(0, -0.3, 0, 25.6, 0.48, 25.6, "stone", 0, "#f0eaff")); // plaza, a finger higher than the pavements
pave(5, 28, 5, 28); pave(5, 28, 33, 52); pave(33, 52, 33, 52); pave(33, 52, 5, 6.8);
pave(5, 28, -28, -5); pave(5, 28, -52, -33);
add(box(42.5, -0.3, -16.75, 19, 0.4, 22.5, "dirt"));

// ---- plaza: fountain with a crystal column ----
P.push(cyl(0, 0, 0, 5, 0.42, "concrete", "#d9d4f2"), cyl(0, 0, 0, 4.3, 0.47, "water"), cyl(0, 0, 0, 1.5, 1.5, "concrete", "#d9d4f2"), cyl(0, 1.5, 0, 0.55, 5.6, "glass"));
add(
  box(9.4, 0, 3.6, 1.3, 1.15, 3.6, "concrete", 0, "#c9cdea"), box(9.4, 0, -3.6, 1.3, 1.15, 3.6, "concrete", 0, "#c9cdea"), // planters
  box(3.6, 0, 9.4, 3.6, 1.15, 1.3, "concrete", 0, "#c9cdea"), box(-3.6, 0, 9.4, 3.6, 1.15, 1.3, "concrete", 0, "#c9cdea"),
  box(9.6, 0, 10, 2.6, 2.2, 2.2, "metal", 0, "#5fd0d8"), box(9.6, 2.2, 10, 3.2, 0.18, 2.8, "metal", 0, "#3c4a86"), // kiosk
);

// ---- A1: arcade, x 13..27, z 13..27 ----
{
  const m: Mat = "brick", t = "#e7a9d6", f = "#c8c2ea";
  wall("x", 13.15, 13, 27, 0, W, -1, m, t, [door(20, 4)], "shop");
  wall("x", 26.85, 13, 27, 0, W, 1, m, t, [door(17), win(22, 3, 2.4)], "shop");
  wall("z", 13.15, 13.3, 26.7, 0, W, -1, m, t, [door(18), win(23, 3.4, 2.4)], "shop");
  wall("z", 26.85, 13.3, 26.7, 0, W, 1, m, t, [door(15, 2.7)], "shop");
  slab(12.9, 27.1, 12.9, 27.1, L1, "concrete", f, [23.75, 26.85, 17, 24]);
  add(ramp(25.3, KERB, 20.5, 3.1, 7, L1 - KERB, Math.PI, "wood"));
  wall("x", 13.15, 13, 27, L1, W, -1, m, t, [win(17, 3.4), win(23, 3.4)]);
  wall("x", 26.85, 13, 27, L1, W, 1, m, t, [door(20, 2.8)]);
  wall("z", 13.15, 13.3, 26.7, L1, W, -1, m, t, [win(20, 4.4)]);
  wall("z", 26.85, 13.3, 26.7, L1, W, 1, m, t, [door(15, 2.7), win(20.5, 3)]);
  add(ramp(14.75, L1, 19.5, 3, 7, L1, 0, "wood"));
  slab(12.9, 27.1, 12.9, 27.1, L2, "concrete", f, [13.25, 16.25, 16, 23]);
  rail("x", 13.02, L2, m, t, [12.9, 18.4], [21.6, 27.1]); rail("x", 26.98, L2, m, t, [12.9, 18], [21, 27.1]);
  rail("z", 13.02, L2, m, t, [13.15, 26.85]); rail("z", 26.98, L2, m, t, [13.15, 18], [21, 26.85]);
  // game cabinets, counter, columns; roof: stair rail, water tank, air conditioners
  for (const x of [16.6, 17.8, 19, 20.2]) add(box(x, KERB, 21.6, 0.95, 1.95, 0.9, "metal", 0, x === 17.8 ? "#ff7ab8" : x === 19 ? "#6fe0ff" : "#8f7bff"));
  add(
    box(17.4, KERB, 24.2, 3.4, 1.15, 0.8, "wood"), box(20.6, L1, 17.6, 3.4, 1.15, 0.9, "wood"), box(18.6, L1, 23.4, 0.9, 1.15, 2.6, "wood"),
    box(16.4, L2, 19.5, 0.25, 0.9, 7, m, 0, t), cyl(23.8, L2, 16.6, 1.5, 2.6, "wood", "#c08cff"), box(19.6, L2, 24.2, 2.2, 1.3, 1.4, "metal", 0, "#b8c2e6"), box(23.6, L2, 22.4, 1.4, 1.3, 2.4, "metal", 0, "#b8c2e6"),
  );
}

// ---- B1: hotel, x 13..27, z -27..-13 ----
{
  const m: Mat = "concrete", t = "#8fd3e6", f = "#c8c2ea";
  wall("x", -13.15, 13, 27, 0, W, 1, m, t, [door(20, 4)], "shop");
  wall("x", -26.85, 13, 27, 0, W, -1, m, t, [door(25)], "shop");
  wall("z", 13.15, -26.7, -13.3, 0, W, -1, m, t, [door(-19)], "shop");
  wall("z", 26.85, -26.7, -13.3, 0, W, 1, m, t, [door(-18), win(-22.4, 2.6, 2.4)], "shop");
  slab(12.9, 27.1, -27.1, -12.9, L1, "wood", "#d9b6c8", [16.2, 23.2, -26.85, -23.75]);
  add(ramp(19.7, KERB, -25.3, 3.1, 7, L1 - KERB, H, "stone", "#d8a0b8"));
  wall("x", -13.15, 13, 27, L1, W, 1, m, t, [win(17, 3), win(23, 3)]);
  wall("x", -26.85, 13, 27, L1, W, -1, m, t, [door(25), win(20, 3)]);
  wall("z", 13.15, -26.7, -13.3, L1, W, -1, m, t, [win(-20, 4.4)]);
  wall("z", 26.85, -26.7, -13.3, L1, W, 1, m, t, [door(-18, 2.8), win(-22.5, 2.4)]);
  add(ramp(14.75, L1, -18.8, 3, 6.4, L1, Math.PI, "stone", "#d8a0b8"));
  slab(12.9, 27.1, -27.1, -12.9, L2, "concrete", f, [13.25, 16.25, -22, -15.6]);
  rail("x", -13.02, L2, m, t, [12.9, 18.4], [21.6, 27.1]); rail("x", -26.98, L2, m, t, [12.9, 19], [22, 27.1]);
  rail("z", 13.02, L2, m, t, [-26.85, -13.15]); rail("z", 26.98, L2, m, t, [-26.85, -21], [-18, -13.15]);
  add(
    box(21, 0, -19.6, 2.4, W, 2.4, "stone", 0, "#d8a0b8"), box(21, L1, -19.6, 2.4, W, 2.4, "stone", 0, "#d8a0b8"), // lift shaft
    box(17, KERB, -20.6, 3.2, 1.15, 0.9, "wood"), box(24, KERB, -21.4, 1.8, 1.15, 0.9, "wood"), box(19.4, L1, -16, 0.9, 1.15, 2.6, "wood"),
    box(16.4, L2, -18.8, 0.25, 0.9, 6.4, m, 0, t), box(22, L2, -21, 4.4, 3, 4, m, 0, "#9fb6ff"), box(18.8, L2, -24.4, 1.4, 1.3, 1.8, "metal", 0, "#b8c2e6"),
  );
}

// ---- bridges ----
const bridge = (x0: number, x1: number, z0: number, z1: number, y: number, along: "x" | "z", tint = "#7f93d8") => {
  add(box((x0 + x1) / 2, y - DECK, (z0 + z1) / 2, x1 - x0, DECK, z1 - z0, "metal", 0, tint));
  const len = along === "x" ? x1 - x0 : z1 - z0, seg = Math.max(1.2, len * 0.42); // broken rails: cover and ways to drop down
  for (const s of [0, 1]) {
    const k = s, c = (along === "x" ? x0 : z0) + (k ? len - seg / 2 - 0.1 : seg / 2 + 0.1);
    add(along === "x" ? box(c, y, s ? z1 - 0.07 : z0 + 0.07, seg, 0.9, 0.12, "metal", 0, tint) : box(s ? x1 - 0.07 : x0 + 0.07, y, c, 0.12, 0.9, seg, "metal", 0, tint));
  }
};
bridge(18.4, 21.6, -12.9, 12.9, L2, "z", "#c78bff"); // sky bridge over the main street
bridge(27.1, 33.9, 13.5, 16.5, L1, "x"); // arcade - car park
bridge(18.5, 21.5, 27.1, 35.9, L1, "z"); // arcade - market
bridge(27.1, 33.9, -19.5, -16.5, L1, "x"); // hotel - building site
bridge(23.5, 26.5, -35.9, -27.1, L1, "z"); // hotel - shop

// ---- A2: car park, x 34..52, z 7..27 ----
{
  const c = "#aab4e0";
  slab(33.9, 52.1, 6.9, 27.1, L1, "concrete", c, [46, 50, 17, 25]);
  add(ramp(48, 0, 21, 4, 8, L1, Math.PI, "concrete", "#f0d878"));
  for (const x of [34.4, 40, 45.6, 51.6]) for (const z of [7.4, 16.6, 26.6]) add(box(x, 0, z, 0.6, W, 0.6, "concrete", 0, "#f0d878"));
  rail("x", 7.02, L1, "concrete", c, [33.9, 52.1]); rail("x", 26.98, L1, "concrete", c, [33.9, 43.7], [46.8, 52.1]);
  rail("z", 34.02, L1, "concrete", c, [7.15, 13.4], [16.6, 26.85]); rail("z", 51.98, L1, "concrete", c, [7.15, 16], [19, 26.85]);
  add(box(37.2, 0, 7.4, 4, 1.15, 0.3, "concrete", 0, c), box(48.6, 0, 7.4, 4.4, 1.15, 0.3, "concrete", 0, c), box(34.4, 0, 24, 0.3, 1.15, 4, "concrete", 0, c));
  add(ramp(40, 0, 28.5, 2.8, 8, L1, H, "metal", "#7f93d8"), box(45.4, W, 28.52, 2.8, DECK, 2.84, "metal", 0, "#7f93d8"), box(46.6, 0, 29.7, 0.2, W, 0.2, "metal", 0, "#7f93d8"));
  add(box(42, L1, 12.5, 3, 2.4, 0.4, "concrete", 0, c), box(39.6, L1, 21, 0.4, 2.4, 3, "concrete", 0, c));
}
// ---- A3: covered market, x 8..26.6, z 36..50 ----
{
  slab(8, 26.6, 35.9, 50, L1, "wood", "#ffb7a0");
  for (const x of [8.4, 17.3, 26.2]) for (const z of [36.4, 43, 49.6]) add(box(x, KERB, z, 0.4, W - KERB, 0.4, "wood"));
  add(ramp(28, 0, 46, 2.8, 8, L1, Math.PI, "wood"), box(28, W, 40.6, 2.8, DECK, 2.8, "wood"), box(29.2, 0, 39.4, 0.3, W, 0.3, "wood"));
  // stalls: counter and back wall
  for (const [x, z, w, d] of [[11.4, 39.4, 3.6, 0.9], [17.2, 46.6, 3.6, 0.9], [23.2, 39.6, 3.4, 0.9]]) add(box(x, KERB, z, w, 1.15, d, "wood", 0, "#8fe0c8"));
  add(box(11.2, KERB, 46.4, 0.4, 2.2, 3.6, "wood", 0, "#ffd27a"), box(17.3, KERB, 40.8, 0.4, 2.2, 3, "wood", 0, "#ffd27a"), box(23.4, KERB, 45.6, 0.4, 2.2, 3.4, "wood", 0, "#ffd27a"));
  add(box(13, L1, 41, 3.2, 1.2, 1.6, "glass"), box(21, L1, 45.6, 3.2, 1.2, 1.6, "glass"), box(11.4, L1, 47, 1.6, 1.4, 1.6, "metal", 0, "#b8c2e6")); // skylights
}
// ---- A4: office tower ----
const tower = (x: number, z: number, w: number, h: number, tint: string) => {
  add(box(x, 0, z, w, h, w, "concrete", 0, tint), box(x, 0, z, w + 0.5, 0.9, w + 0.5, "stone", 0, "#a9a6d8"), box(x, h, z, w * 0.6, 3, w * 0.6, "concrete", 0, tint));
  for (const [dx, dz, yaw] of [[1, 0, H], [-1, 0, -H], [0, 1, 0], [0, -1, Math.PI]]) twin(cityFacades, { x: x + (dx * w) / 2, z: z + (dz * w) / 2, yaw, w, y0: 0.9, y1: h, style: "tower" });
};
tower(44, 43.5, 11, 24, "#8a93d6");

// ---- B2: building site, x 34..52, z -27..-7 ----
{
  const c = "#c3bfe0";
  slab(33.9, 52.1, -27.1, -6.9, L1, "concrete", c, [35, 38.2, -17, -9]);
  add(ramp(36.6, 0.1, -13, 3.2, 8, L1 - 0.1, Math.PI, "wood"));
  slab(39.5, 52.1, -27.1, -16, L2, "concrete", c);
  add(ramp(43, L1, -12.25, 3, 7.5, L1, Math.PI, "wood"), ramp(50, L1, -12.25, 3, 7.5, L1, Math.PI, "wood"));
  for (const x of [34.4, 40, 46, 51.6]) for (const z of [-7.4, -17.4, -26.6]) if (!(x === 34.4 && z === -17.4)) {
    add(box(x, 0, z, 0.6, W, 0.6, "concrete", 0, c));
    if (x > 35 && z < -8) add(box(x, L1, z, 0.6, W, 0.6, "concrete", 0, c));
  }
  add(
    box(44, 0, -21.5, 0.3, 2.9, 5, "brick"), box(48.4, 0, -12, 4, 1.2, 0.4, "brick"), box(42, 0, -10, 0.4, 1.2, 3.4, "brick"), box(36.4, L1, -24, 3.4, 1.2, 0.4, "brick"), // unfinished walls
    box(49, L1, -22, 0.3, 2.9, 3.6, "brick"), box(43.4, L1, -23.4, 3.6, 1.2, 0.3, "brick"), box(47.2, L2, -21, 2.6, 1.2, 1.2, "wood"), box(42, L2, -24, 1.2, 1.2, 2.6, "wood"),
    ramp(40, 0, -28.5, 2.8, 8, L1, H, "metal", "#7f93d8"), box(45.4, W, -28.52, 2.8, DECK, 2.84, "metal", 0, "#7f93d8"), box(46.6, 0, -29.7, 0.2, W, 0.2, "metal", 0, "#7f93d8"),
    box(53.2, 0, -22, 0.9, 30, 0.9, "metal", 0, "#ffc23d"), // crane mast
  );
}
// ---- B3: diner and shop, one floor ----
{
  const m: Mat = "brick", t = "#a7b8ff", t2 = "#ffc49a", f = "#c8c2ea";
  wall("x", -36.15, 17.5, 27, 0, W, 1, m, t, [door(22, 3), win(25.2, 1.8)], "shop"); wall("x", -49.85, 17.5, 27, 0, W, -1, m, t, [], "shop");
  wall("z", 17.65, -49.7, -36.3, 0, W, -1, m, t, [door(-43)], "shop"); wall("z", 26.85, -49.7, -36.3, 0, W, 1, m, t, [door(-46), win(-40.4, 3, 2.4)], "shop");
  slab(17.4, 27.1, -50.1, -35.9, L1, "concrete", f);
  wall("x", -36.15, 5.5, 13.5, 0, W, 1, m, t2, [door(10, 2.8), win(7.2, 1.8)], "shop"); wall("x", -49.85, 5.5, 13.5, 0, W, -1, m, t2, [door(9)], "shop");
  wall("z", 5.65, -49.7, -36.3, 0, W, -1, m, t2, [door(-46), win(-40.6, 3.6, 2.4)], "shop"); wall("z", 13.35, -49.7, -36.3, 0, W, 1, m, t2, [door(-43)], "shop");
  slab(5.4, 13.6, -50.1, -35.9, L1, "concrete", f);
  add(box(15.5, W, -40, 3.8, 0.2, 2.8, "wood"));
  add(ramp(23, 0, -51.5, 2.8, 8, L1, -H, "metal", "#7f93d8"), box(17.6, W, -51.52, 2.8, DECK, 2.84, "metal", 0, "#7f93d8"), box(16.4, 0, -52.7, 0.2, W, 0.2, "metal", 0, "#7f93d8"));
  add(
    box(20.4, KERB, -39.6, 0.7, 1.8, 3, "wood"), box(23.8, KERB, -42.6, 0.7, 1.8, 3, "wood"), box(20.6, KERB, -46.6, 3, 1.15, 0.8, "wood"),
    box(11.4, KERB, -39.4, 0.9, 1.15, 3.4, "metal", 0, "#ff9ab0"), box(8.4, KERB, -42.6, 2, 1.15, 0.8, "wood"),
    box(24, L1, -46.4, 2, 1.3, 1.6, "metal", 0, "#b8c2e6"), box(20.4, L1, -39.4, 3.4, 1.2, 0.4, m, 0, t), box(9.4, L1, -46, 1.6, 1.3, 2, "metal", 0, "#b8c2e6"), box(8, L1, -37.6, 3, 1.2, 0.4, m, 0, t2),
  );
}
// ---- B4: container yard under a tower ----
tower(46, -45, 9, 20, "#c08ad0");
const container = (x: number, z: number, along: "x" | "z", tint: string, y = 0) => add(along === "x" ? box(x, y, z, 6, 2.6, 2.5, "metal", 0, tint) : box(x, y, z, 2.5, 2.6, 6, "metal", 0, tint));
container(35.4, -46, "z", "#ff8a5c"); add(ramp(35.4, 0, -39.8, 2.5, 6.4, 2.6, Math.PI, "metal", "#7f93d8"));
container(35.4, -52.2, "z", "#54c7c0"); container(43, -35.2, "x", "#ffd04f"); 

// ---- street furniture and vehicles ----
const car = (x: number, z: number, yaw: number, tint: string, y = 0) => {
  add(box(x, y + 0.12, z, 1.95, 0.78, 4.5, "metal", yaw, tint), box(x + Math.sin(yaw) * -0.25, y + 0.9, z + Math.cos(yaw) * -0.25, 1.7, 0.6, 2.3, "glass", yaw));
  if (!y) twin(cityCars, { x, z, yaw, kind: "car", tint }); else upstairs.push([x, y, z, yaw]);
};
const upstairs: [number, number, number, number][] = [];
export const cityUpCars = upstairs;
const van = (x: number, z: number, yaw: number, tint: string) => { add(box(x, 0.12, z, 2.2, 2.2, 5.2, "metal", yaw, tint)); twin(cityCars, { x, z, yaw, kind: "van", tint }); };
const bus = (x: number, z: number, yaw: number, tint: string) => { add(box(x, 0.12, z, 2.6, 2.9, 9.5, "metal", yaw, tint)); twin(cityCars, { x, z, yaw, kind: "bus", tint }); };
car(18, 3.2, H, "#ff5d7a"); car(26, -2.6, -H + 0.12, "#ffd04f"); bus(33.5, 2.6, H, "#7f8cff"); add(ramp(25.4, 0, 2.6, 2.4, 6.7, 3.02, H, "metal", "#ffc23d")); van(43, -2.7, -H, "#ffffff"); car(50.5, 2.4, H + 0.5, "#54c7c0");
car(3.1, 18.5, 0, "#8f7bff"); van(-2.7, 24.5, Math.PI, "#ff9a5c"); car(2.4, 31, 0.35, "#6fe0ff"); car(-3, 39, Math.PI, "#ff5d7a"); bus(2.3, 45.5, 0, "#54c7c0"); add(ramp(2.3, 0, 37.4, 2.4, 6.7, 3.02, 0, "metal", "#ffc23d")); // loading ramps: no bus roof is out of reach
car(37.2, 11, H, "#54c7c0"); car(43, 22.4, H, "#ff9a5c"); car(37.4, 17.6, H, "#ffffff"); car(37.4, 24.2, H, "#ffd04f", L1); car(48.4, 10.2, 0, "#ff5d7a", L1);
const bin = (x: number, z: number, yaw: number, tint = "#4fae8c") => add(box(x, 0, z, 2.4, 1.35, 1.3, "metal", yaw, tint));
bin(32, 10, H); bin(24, 32.2, 0, "#5a78d8"); bin(32, 38, H); bin(29, -9.6, H); bin(32.1, -24.6, H, "#5a78d8"); bin(12, -32.1, 0); bin(29.1, -40, H); 
bin(55.2, 16, H); bin(53, 36, H, "#5a78d8"); bin(55.2, -12, H); bin(20, 55.2, 0); bin(40, 53, 0, "#5a78d8"); bin(30.5, -52.8, 0, "#5a78d8"); bin(53, -37, H);
add(
  box(48, 0, 30.8, 0.5, 1.15, 3, "concrete"), box(35, 0, 32, 3, 1.15, 0.5, "concrete"), box(10.4, 0, 30.4, 3, 1.15, 0.5, "concrete"), box(39.5, 0, -31.8, 3, 1.15, 0.5, "concrete"),
  box(5.9, KERB, 23, 1.1, 1.0, 3, "concrete", 0, "#c9cdea"), box(5.9, KERB, 36.2, 1.1, 1.0, 3, "concrete", 0, "#c9cdea"), box(5.9, KERB, -22, 1.1, 1.0, 3, "concrete", 0, "#c9cdea"),
  box(23, KERB, 7.2, 3, 1.0, 1.1, "concrete", 0, "#c9cdea"), box(23.4, KERB, -7.4, 3, 1.0, 1.1, "concrete", 0, "#c9cdea"),
  box(52.6, 0, 43.4, 0.6, 2.2, 3.2, "concrete", 0, "#aab4e0"), box(36, 0, 48.6, 3.4, 2.2, 0.6, "concrete", 0, "#aab4e0"),
);

// ---- lamps, signs, ceiling lights (decoration, the posts are thin and solid) ----
const lamp = (x: number, z: number, y: number, yaw: number, color = "#ffd59a") => { add(cyl(x, y, z, 0.11, 5.2, "metal", "#4a558e")); for (const s of [1, -1]) cityLamps.push({ x: x * s, z: z * s, y, yaw: yaw + (s < 0 ? Math.PI : 0), color }); };
// yaw: the arm points along local +z
lamp(12, 5.8, 0.18, Math.PI); lamp(30.5, 5.6, 0, Math.PI, "#9fe8ff"); lamp(45, 5.6, 0.15, Math.PI); lamp(38.5, -5.7, 0, 0); lamp(52.5, -5.6, 0, 0, "#9fe8ff");
lamp(5.6, 14, KERB, -H, "#9fe8ff"); lamp(5.6, 43, KERB, -H); lamp(5.6, -16, KERB, -H); lamp(5.4, -52.6, 0, -H);
lamp(32.6, 30.4, 0, -H, "#ff9ad8"); lamp(33.6, -31.2, 0, H, "#ff9ad8"); lamp(52.4, -31, 0, H, "#9fe8ff"); lamp(39.6, -53, 0, Math.PI);

twin(citySigns,
  { x: 20, y: 3.8, z: 12.86, yaw: Math.PI, w: 5.4, h: 1.1, kind: "text:ARCADIO", color: "#ff4fb4", color2: "#53e7ff" },
  { x: 12.86, y: 5.1, z: 24.4, yaw: -H, w: 2.6, h: 2.2, kind: "bolt", color: "#ffe14d", color2: "#ff4fb4" },
  { x: 20, y: 3.8, z: -12.86, yaw: 0, w: 5.4, h: 1.1, kind: "text:NOVOTA", color: "#53e7ff", color2: "#ffb13d" },
  { x: 12.86, y: 5.1, z: -24.4, yaw: -H, w: 2.4, h: 2.4, kind: "star", color: "#53e7ff", color2: "#b06bff" },
  { x: 22, y: 3.4, z: -35.84, yaw: 0, w: 4.6, h: 0.9, kind: "text:ZIPMART", color: "#7dff8a", color2: "#53e7ff" },
  { x: 10, y: 3.4, z: -35.84, yaw: 0, w: 4, h: 0.9, kind: "text:OOLO", color: "#ff7a3d", color2: "#ffe14d" },
  { x: 5.34, y: 2.95, z: -40.6, yaw: -H, w: 3.4, h: 0.7, kind: "arrows", color: "#ffe14d", color2: "#ff4fb4" },
  { x: 7.94, y: 3.1, z: 43, yaw: -H, w: 6, h: 1, kind: "text:BAZAAR", color: "#ffb13d", color2: "#7dff8a" },
  { x: 16, y: 3.1, z: 35.84, yaw: Math.PI, w: 4.2, h: 0.8, kind: "arrows", color: "#7dff8a", color2: "#ffb13d" },
  { x: 43, y: 3.9, z: 6.86, yaw: Math.PI, w: 3.2, h: 1.1, kind: "text:PARQ", color: "#53e7ff", color2: "#53e7ff" },
  { x: 33.84, y: 3.9, z: 21.4, yaw: -H, w: 3.4, h: 0.8, kind: "arrows", color: "#53e7ff", color2: "#53e7ff" },
  { x: 44, y: 9, z: 37.94, yaw: Math.PI, w: 6.4, h: 6.4, kind: "ring", color: "#ff4fb4", color2: "#ffe14d" },
  { x: 38.44, y: 9, z: 43.5, yaw: -H, w: 5, h: 5, kind: "bolt", color: "#53e7ff", color2: "#ff4fb4" },
  { x: 41.44, y: 8, z: -45, yaw: -H, w: 4.6, h: 4.6, kind: "star", color: "#ffb13d", color2: "#ff4fb4" },
  { x: 46, y: 8, z: -40.44, yaw: 0, w: 5, h: 5, kind: "waves", color: "#7dff8a", color2: "#53e7ff" },
  { x: 22, y: 8.6, z: -18.94, yaw: 0, w: 3.8, h: 1.6, kind: "waves", color: "#ff4fb4", color2: "#53e7ff" },
  { x: 55.94, y: 3.2, z: 0, yaw: -H, w: 7, h: 1.6, kind: "arrows", color: "#ff7a3d", color2: "#ff7a3d" },
  { x: 0, y: 3.2, z: 55.94, yaw: Math.PI, w: 7, h: 1.6, kind: "arrows", color: "#ff7a3d", color2: "#ff7a3d" },
);
const tube = (x: number, y: number, z: number, len: number, yaw: number, color: string, floor: number) => twin(cityTubes as (Tube & { yaw: number })[], { x, y, z, len, yaw, color, floor });
tube(17, W, 16.5, 4, H, "#ff8ad0", KERB); tube(20, W, 23, 5, H, "#7fe8ff", KERB); tube(19.5, L1 + W, 20, 5, 0, "#ffd59a", L1); tube(24, L1 + W, 15, 3, H, "#ff8ad0", L1);
tube(17, W, -16.5, 4, H, "#ffd59a", KERB); tube(24.6, W, -21, 4, 0, "#7fe8ff", KERB); tube(17.6, L1 + W, -21.5, 4, 0, "#ffd59a", L1); tube(24.4, L1 + W, -17, 4, 0, "#ff8ad0", L1);
tube(37.2, W, 14, 6, 0, "#e6f0ff", 0); tube(43, W, 14, 6, 0, "#e6f0ff", 0); tube(42.8, W, 22.5, 5, 0, "#e6f0ff", 0);
tube(11.4, W, 42, 4, 0, "#ffd59a", KERB); tube(17.2, W, 44, 4, H, "#ffb0a0", KERB); tube(23.2, W, 42, 4, 0, "#ffd59a", KERB);
tube(22, W, -40, 5, H, "#c8ffd8", KERB); tube(22, W, -46, 5, H, "#c8ffd8", KERB); tube(9.5, W, -39.6, 4, H, "#ffc08a", KERB); tube(9.5, W, -46, 4, H, "#ffc08a", KERB);
tube(39.4, W, -21, 4, 0, "#ffe27a", 0.1); tube(48, W, -21, 4, 0, "#ffe27a", 0.1); tube(46, L1 + W, -21.5, 4, H, "#ffe27a", L1);

// ---- gameplay points ----
const look = (x: number, y: number, z: number, yaw?: number): Spawn => ({ pos: v(x, y, z), yaw: yaw ?? Math.atan2(x, z) });
const spawns: Spawn[] = [
  look(22, 0.2, 18.5), look(24, 0.2, -15.5), look(41, 0.05, 17.4), look(42, L1 + 0.05, 17), look(14, 0.2, 45), look(23, L1 + 0.05, 41.5), look(50.6, 0.2, 50.4), look(34.6, 0.2, 35.4),
  look(48, 0.15, -20), look(39, L1 + 0.05, -21), look(24, 0.2, -45), look(9.4, 0.2, -45), look(38.6, 0.05, -44),
];
const both = (l: V3[]) => l.flatMap((p) => [p, v(-p.x, p.y, -p.z)]);
const pick = (type: Pickup["type"], x: number, y: number, z: number, respawn = 20): Pickup[] => both([v(x, y, z)]).map((pos) => ({ type, pos, respawn }));

export const city: GameMap = {
  id: "city", name: "Neon District", blurb: "Rooftops, alleys and neon after dark", half: HALF, pieces: P,
  orbit: { r: 47, y: 23, pitch: -0.4 },
  pads: [
    ...([[v(7, KERB, 20), v(6.8, 17, 0), v(19, L2, 20)], [v(43, 0, 1.6), v(0, 13, 7.4), v(43, L1, 12)], [v(9, 0, -30.5), v(0, 13, -8.1), v(9, L1, -42)], [v(46, 0, -4.2), v(0, 17, -8.8), v(46, L2, -19.7)]] as [V3, V3, V3][])
      .flatMap(([pos, vel, land]) => [{ pos, r: 0.9, vel, land }, { pos: v(-pos.x, pos.y, -pos.z), r: 0.9, vel: v(-vel.x, vel.y, -vel.z), land: v(-land.x, land.y, -land.z) }]),
  ],
  playerSpawns: spawns.flatMap((s) => [s, { pos: v(-s.pos.x, s.pos.y, -s.pos.z), yaw: s.yaw + Math.PI }]),
  teamSpawns: Array.from({ length: 8 }, (_, i) => { const a = ((i + 0.5) / 8) * Math.PI * 2; return { pos: v(Math.cos(a) * 6.4, 0.2, Math.sin(a) * 6.4), yaw: Math.atan2(-Math.cos(a), -Math.sin(a)) }; }),
  zombieSpawns: both([v(54, 0, 49), v(54, 0, 30.5), v(54, 0, 10), v(50, 0, 54), v(30.5, 0, 54), v(9, 0, 54), v(54, 0, -8), v(30.5, 0, 28), v(30.5, 0, -30.5), v(54, 0, -50), v(25, 0, -54.4)]),
  pickups: [
    ...pick("health", 20, KERB, 18), ...pick("health", 23, KERB, -17), ...pick("health", 42, 0, 10), ...pick("health", 20, KERB, 43), ...pick("health", 38, 0.1, -21.6),
    ...pick("grenades", 22, L2, 18.6, 25), ...pick("grenades", 49, L2, -24.6, 25), ...pick("grenades", 22, KERB, -44, 25), ...pick("health", 39, 0, -36, 25),
  ],
  props: [
    [PropKind.Barrel, 15.5, 0.2, 10.6], [PropKind.Crate, 17, KERB, 10.8, 0.2], [PropKind.SmallCrate, 17, KERB + 1, 10.8, 0.5], [PropKind.Crate, 24.6, KERB, -10.4, 0.3], [PropKind.Barrel, 15, KERB, -10.4],
    [PropKind.Crate, 30, 0, 18.6, 0.2], [PropKind.Barrel, 31.8, 0, 13], [PropKind.MetalCrate, 42.6, 0, 20, 0.2], [PropKind.Crate, 44, L1, 17.5, 0.3], [PropKind.SmallCrate, 44, L1 + 1, 17.5, 0.1], [PropKind.Barrel, 36, L1, 19.6],
    [PropKind.Crate, 20.4, KERB, 48.6, 0.1], [PropKind.SmallCrate, 13.2, KERB, 37.6, 0.4], [PropKind.Barrel, 24.8, KERB, 47.6], [PropKind.MetalCrate, 35.4, KERB, 40.4, 0.3], [PropKind.Barrel, 50.8, KERB, 36],
    [PropKind.Crate, 47.6, 0.1, -9.6, 0.4], [PropKind.MetalCrate, 39.6, 0.1, -14.6, 0.1], [PropKind.Barrel, 46.6, 0.1, -24.4], [PropKind.Crate, 40, L1, -9.6, 0.2], [PropKind.SmallCrate, 46.6, L2, -25.4, 0.3], [PropKind.Barrel, 50.4, L1, -19.4],
    [PropKind.Crate, 38.8, 0, -49, 0.2], [PropKind.Barrel, 43.8, 0, -38.6], [PropKind.Crate, 20, L2, -1.2, 0.1], [PropKind.SmallCrate, 25.4, KERB, -48.6, 0.2],
  ].flatMap(([k, x, y, z, yaw]) => prop2(k, x, y, z, yaw)),
};
