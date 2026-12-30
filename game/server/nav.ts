// Navigation over the arena, derived from the map's solid pieces: every walkable surface (ground, roofs,
// tower, ledges, ramps) becomes nodes on a 1 m grid, linked where a character can really walk or drop.
// The two questions this takes (what is below a point, does an upright capsule fit) are answered with
// exact formulas instead of physics queries, which makes building a graph fast enough to do at startup.
import type { GameMap, MapId, Piece } from "../shared/map";
import { CHAR_HEIGHT, BODY_R, MIN_GROUND_Y } from "../shared/constants";
import type { V3 } from "../shared/types";
import { RAPIER, STATIC_ONLY, type SimWorld } from "../shared/world";

const STEP = 0.42;
const MAX_DROP = 6;
export const BIG_SCALE = 1.5;
const BIG_R = BODY_R * BIG_SCALE;
const EPS = 5e-4; // a body that exactly touches a wall does not fit; a point exactly on an edge is on it

export interface Node { x: number; y: number; z: number; ny: number; big: boolean }
/** Distance-to-goal per node and the neighbour to walk to next (-1 = goal or unreachable). */
export interface Field { dist: Float32Array; next: Int32Array }
/** Who can walk INTO node n: from[start[n] .. start[n + 1]], with the cost of each link. */
interface Links { start: Int32Array; from: Int32Array; cost: Float32Array }

/** One map piece, prepared for vertical rays and upright capsules. */
class Solid {
  readonly clip: boolean;
  readonly reachX: number; readonly reachZ: number; // half size of the bounding box
  private readonly x: number; private readonly z: number;
  private readonly cos: number; private readonly sin: number;
  private readonly hx: number; private readonly hz: number;
  private readonly bot: number; private readonly top: number;
  /** Upward part of the surface normal, for flat tops and slopes. */
  private readonly ny: number;
  constructor(private readonly p: Piece) {
    const yaw = p.s === "box" || p.s === "ramp" ? p.yaw : 0;
    this.clip = p.mat === "clip";
    this.x = p.pos.x; this.z = p.pos.z; this.cos = Math.cos(yaw); this.sin = Math.sin(yaw);
    this.ny = 1;
    switch (p.s) {
      case "box": this.hx = p.half.x; this.hz = p.half.z; this.bot = p.pos.y - p.half.y; this.top = p.pos.y + p.half.y; break;
      case "cyl": this.hx = this.hz = p.r; this.bot = p.pos.y - p.hh; this.top = p.pos.y + p.hh; break;
      case "ball": this.hx = this.hz = p.r; this.bot = p.pos.y - p.r; this.top = p.pos.y + p.r; break;
      case "ramp": this.hx = p.w / 2; this.hz = p.l / 2; this.bot = p.pos.y; this.top = p.pos.y + p.h; this.ny = p.l / Math.hypot(p.l, p.h); break;
    }
    const c = Math.abs(this.cos), s = Math.abs(this.sin);
    this.reachX = this.hx * c + this.hz * s; this.reachZ = this.hx * s + this.hz * c;
  }
  near(x: number, z: number, d: number) { return Math.abs(x - this.x) <= this.reachX + d && Math.abs(z - this.z) <= this.reachZ + d; }

  /** The solid's extent above (x, z) goes to `column`; false when it is not there at all. */
  at(x: number, z: number): boolean {
    const dx = x - this.x, dz = z - this.z, { p } = this;
    column.bot = this.bot; column.top = this.top; column.ny = this.ny;
    if (p.s === "cyl") return dx * dx + dz * dz <= (p.r + EPS) ** 2;
    if (p.s === "ball") {
      const q = p.r * p.r - dx * dx - dz * dz;
      if (q < 0) return false;
      const h = Math.sqrt(q);
      column.bot = p.pos.y - h; column.top = p.pos.y + h; column.ny = h / p.r;
      return true;
    }
    const lx = dx * this.cos - dz * this.sin, lz = dx * this.sin + dz * this.cos;
    if (Math.abs(lx) > this.hx + EPS || Math.abs(lz) > this.hz + EPS) return false;
    if (p.s === "ramp") column.top = this.bot + p.h * Math.max(0, Math.min(1, lz / p.l + 0.5));
    return true;
  }

  /** Does a vertical segment y0..y1 at (x, z), thickened by r, touch the solid? */
  touches(x: number, z: number, y0: number, y1: number, r: number): boolean {
    if (y0 - r > this.top || y1 + r < this.bot) return false;
    const dx = x - this.x, dz = z - this.z, { p } = this;
    if (p.s === "ball") { const dy = Math.max(y0 - p.pos.y, p.pos.y - y1, 0), R = r + p.r; return dx * dx + dy * dy + dz * dz <= R * R; }
    const dy = Math.max(y0 - this.top, this.bot - y1, 0);
    if (p.s === "cyl") { const h = Math.max(Math.hypot(dx, dz) - p.r, 0); return h * h + dy * dy <= r * r; }
    const ex = Math.max(Math.abs(dx * this.cos - dz * this.sin) - this.hx, 0), lz = dx * this.sin + dz * this.cos;
    if (p.s === "box") { const ez = Math.max(Math.abs(lz) - this.hz, 0); return ex * ex + ez * ez + dy * dy <= r * r; }
    // A ramp is a triangle (seen from the side) times its width.
    const left = r * r - ex * ex, a = -this.hz, b = this.hz, { bot, top } = this;
    if (left < 0) return false;
    if (lz >= a && lz <= b && y1 >= bot && y0 <= bot + p.h * (lz / p.l + 0.5)) return true;
    const d = Math.min(
      apart(lz, y0, a, bot, b, bot), apart(lz, y1, a, bot, b, bot), apart(lz, y0, b, bot, b, top), apart(lz, y1, b, bot, b, top),
      apart(lz, y0, a, bot, b, top), apart(lz, y1, a, bot, b, top), apart(a, bot, lz, y0, lz, y1), apart(b, bot, lz, y0, lz, y1), apart(b, top, lz, y0, lz, y1));
    return d <= left;
  }
}
const column = { bot: 0, top: 0, ny: 1 };
/** Squared distance from a point to a line segment, in the plane. */
function apart(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const ux = bx - ax, uy = by - ay, f = Math.max(0, Math.min(1, ((px - ax) * ux + (py - ay) * uy) / (ux * ux + uy * uy)));
  return (px - ax - ux * f) ** 2 + (py - ay - uy * f) ** 2;
}

/** The map's pieces sorted into 1 m cells. Exported so that a test can compare it with the physics engine. */
export class Solids {
  private readonly cells: Solid[][];
  private readonly W: number;
  constructor(private readonly map: GameMap) {
    const W = (this.W = map.half * 2 + 1), all = map.pieces.map((p) => new Solid(p));
    this.cells = Array.from({ length: W * W }, (_, i) => all.filter((s) => s.near((i % W) - map.half, Math.floor(i / W) - map.half, 0.51 + BIG_R)));
  }
  private near(x: number, z: number) { return this.cells[(Math.round(z) + this.map.half) * this.W + Math.round(x) + this.map.half] ?? []; }
  /** Height of the first surface below a point; null if there is none within len or the point is inside something. */
  down(x: number, y: number, z: number, len: number): number | null {
    let best = -Infinity;
    for (const s of this.near(x, z)) {
      if (s.clip || !s.at(x, z) || column.bot > y) continue;
      if (column.top > y - 1e-4) return null;
      if (column.top > best) best = column.top;
    }
    return best >= y - len ? best : null;
  }
  /** Room for a (big) character with its feet at this height? */
  fits(x: number, feet: number, z: number, big: boolean): boolean {
    const k = big ? BIG_SCALE : 1, r = BODY_R * k, y0 = feet + r, y1 = feet + CHAR_HEIGHT * k - r;
    for (const s of this.near(x, z)) if (s.touches(x, z, y0, y1, r + EPS)) return false;
    return true;
  }
  /** Tops of everything at (x, z) that is flat enough to stand on. */
  tops(x: number, z: number): { y: number; ny: number }[] {
    const out: { y: number; ny: number }[] = [];
    for (const s of this.near(x, z)) if (!s.clip && s.at(x, z) && column.ny >= MIN_GROUND_Y) out.push({ y: column.top, ny: column.ny });
    return out;
  }
}

export class Nav {
  readonly nodes: Node[] = [];
  private readonly N: number; // integer coordinates -(half-1) .. half-1
  private readonly OFF: number;
  private readonly cells: number[][];
  private readonly into: [Links, Links]; // normal, brute

  constructor(map: GameMap) {
    const N = (this.N = map.half * 2 - 1), OFF = (this.OFF = map.half - 1);
    this.cells = Array.from({ length: N * N }, () => []);
    const solids = new Solids(map); // no props: they move, and zombies shove them aside
    const fits = solids.fits.bind(solids), down = solids.down.bind(solids);

    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const x = ix - OFF, z = iz - OFF, tops = solids.tops(x, z);
      for (const { y, ny } of tops) {
        // Skip surfaces that are buried under another one (ice over snow, a box standing on the floor).
        if (tops.some((o) => o.y > y && o.y - y < 1.5)) continue;
        // A second try one step higher accepts spots next to a curb, which bodies roll over.
        const room = (r: number, b: boolean) => fits(x, y + r * (1 / ny - 1) + 0.05, z, b) || fits(x, y + STEP, z, b);
        if (!room(BODY_R, false)) continue;
        this.cells[iz * N + ix].push(this.nodes.length);
        this.nodes.push({ x, y, z, ny, big: room(BIG_R, true) });
      }
    }

    const into: number[][][] = [0, 1].map(() => this.nodes.map(() => []));
    const link = (a: number, b: number, len: number, isBig: boolean): number => {
      const p = this.nodes[a], q = this.nodes[b];
      if (isBig && !(p.big && q.big)) return 0;
      const steps = Math.round(len / 0.2);
      // Walkable: no vertical jump above a step anywhere along the way, and room for the body.
      let y = p.y, ok = true;
      for (let i = 1; i <= steps && ok; i++) {
        const f = i / steps, x = p.x + (q.x - p.x) * f, z = p.z + (q.z - p.z) * f;
        const g = down(x, Math.max(p.y, q.y) + 0.9, z, 3);
        if (g === null || Math.abs(g - y) > STEP) ok = false;
        else { y = g; if (i < steps && !fits(x, g + STEP, z, isBig)) ok = false; }
      }
      if (ok && Math.abs(y - q.y) < 0.1) return len + Math.abs(q.y - p.y) * 0.5;
      // Drop: step off an edge and fall.
      const fall = p.y - q.y;
      if (fall <= STEP || fall > MAX_DROP) return 0;
      for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        if (!fits(p.x + (q.x - p.x) * f, p.y + STEP, p.z + (q.z - p.z) * f, isBig)) return 0;
      }
      const g = down(q.x, p.y + 0.5, q.z, fall + 1);
      return g !== null && Math.abs(g - q.y) < 0.1 ? len + 1.5 : 0;
    };
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
    for (let a = 0; a < this.nodes.length; a++) {
      const p = this.nodes[a];
      for (const [dx, dz] of DIRS) {
        const ix = p.x + OFF + dx, iz = p.z + OFF + dz;
        if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
        const len = Math.hypot(dx, dz);
        for (const b of this.cells[iz * N + ix]) {
          if (this.nodes[b].y - p.y > 1.5 || p.y - this.nodes[b].y > MAX_DROP) continue;
          if (len === 2 && p.y - this.nodes[b].y <= STEP) continue; // two-cell links exist for drops only
          for (const k of [0, 1]) {
            const c = link(a, b, len, k === 1);
            if (c > 0) into[k][b].push(a, c);
          }
        }
      }
    }
    this.into = into.map((lists) => {
      const start = new Int32Array(lists.length + 1);
      lists.forEach((l, n) => { start[n + 1] = start[n] + l.length / 2; });
      const from = new Int32Array(start[lists.length]), cost = new Float32Array(from.length);
      lists.forEach((l, n) => { for (let i = 0; i < l.length; i += 2) { from[start[n] + i / 2] = l[i]; cost[start[n] + i / 2] = l[i + 1]; } });
      return { start, from, cost };
    }) as [Links, Links];
  }

  /** Node under (or nearest to) a feet position, -1 if there is none close by. */
  find(x: number, y: number, z: number, big = false): number {
    const { N, OFF } = this;
    const cx = Math.round(x) + OFF, cz = Math.round(z) + OFF;
    let best = -1, bd = Infinity;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
      for (const i of this.cells[iz * N + ix]) {
        const n = this.nodes[i];
        if (big && !n.big) continue;
        const dy = y - n.y; // standing above is fine (crates, jumping), below is not
        if (dy < -0.8) continue;
        const d = Math.hypot(n.x - x, n.z - z) + Math.abs(dy) * 1.5;
        if (d < bd) { bd = d; best = i; }
      }
    }
    return best;
  }

  /** Nodes from which a target at `p` can be reached by hand: around it, not above it, nothing solid between. */
  seeds(sim: SimWorld, p: V3, big: boolean): [number, number][] {
    const out: [number, number][] = [], { N, OFF } = this;
    const cx = Math.round(p.x) + OFF, cz = Math.round(p.z) + OFF;
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
      const ix = cx + dx, iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= N || iz >= N) continue;
      for (const i of this.cells[iz * N + ix]) {
        const n = this.nodes[i];
        if (big && !n.big) continue;
        const dy = p.y - n.y, h = Math.hypot(n.x - p.x, n.z - p.z);
        if (dy < -0.8 || dy > 2.6 || h > 2.2) continue;
        const o = { x: n.x, y: n.y + 1, z: n.z }, d = { x: p.x - n.x, y: p.y + 1 - o.y, z: p.z - n.z };
        if (sim.world.castRay(new RAPIER.Ray(o, d), 1, true, undefined, STATIC_ONLY)) continue;
        out.push([i, h + Math.abs(dy) * 4]);
      }
    }
    if (!out.length) { const i = this.find(p.x, p.y, p.z, big); if (i >= 0) out.push([i, 3]); }
    return out;
  }

  /** Dijkstra from all targets outwards, in one go. */
  flow(sim: SimWorld, targets: V3[], big: boolean, f?: Field): Field {
    const s = new FlowSearch(this, big, f);
    s.begin(sim, targets);
    s.run(Infinity);
    return s.field;
  }
  linksInto(big: boolean): Links { return this.into[big ? 1 : 0]; }
}

/** A flow field search that can be spread over many ticks. */
export class FlowSearch {
  private heapK = new Float64Array(1 << 12);
  private heapV = new Int32Array(1 << 12);
  private size = 0;
  readonly field: Field;
  constructor(private readonly nav: Nav, private readonly big: boolean, field?: Field) {
    const n = nav.nodes.length;
    this.field = field ?? { dist: new Float32Array(n), next: new Int32Array(n) };
  }
  begin(sim: SimWorld, targets: V3[]) {
    const { dist, next } = this.field;
    dist.fill(Infinity); next.fill(-1);
    this.size = 0;
    for (const t of targets) for (const [i, c] of this.nav.seeds(sim, t, this.big)) if (c < dist[i]) { dist[i] = c; this.push(c, i); }
  }
  private push(k: number, v: number) {
    if (this.size === this.heapK.length) {
      const K = new Float64Array(this.size * 2), V = new Int32Array(this.size * 2);
      K.set(this.heapK); V.set(this.heapV); this.heapK = K; this.heapV = V;
    }
    const { heapK, heapV } = this;
    let i = this.size++;
    while (i > 0) { const p = (i - 1) >> 1; if (heapK[p] <= k) break; heapK[i] = heapK[p]; heapV[i] = heapV[p]; i = p; }
    heapK[i] = k; heapV[i] = v;
  }
  /** Handles up to `budget` nodes; true when the field is complete. */
  run(budget: number): boolean {
    const { dist, next } = this.field, { start, from, cost } = this.nav.linksInto(this.big);
    while (this.size > 0) {
      if (budget-- <= 0) return false;
      const { heapK, heapV } = this, k = heapK[0], v = heapV[0], size = --this.size;
      if (size > 0) {
        const lk = heapK[size], lv = heapV[size];
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= size) break;
          if (c + 1 < size && heapK[c + 1] < heapK[c]) c++;
          if (heapK[c] >= lk) break;
          heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c;
        }
        heapK[i] = lk; heapV[i] = lv;
      }
      const dv = dist[v];
      if (k > dv + 1e-4) continue;
      for (let e = start[v], end = start[v + 1]; e < end; e++) {
        const a = from[e], d = dv + cost[e];
        if (d < dist[a] - 1e-4) { dist[a] = d; next[a] = v; this.push(d, a); }
      }
    }
    return true;
  }
}

/** Keeps a flow field fresh: one is in use while the next one is worked out, a little every tick. */
export class LiveField {
  current: Field | null = null;
  private readonly a: FlowSearch; private readonly b: FlowSearch;
  private busy: FlowSearch | null = null;
  get working() { return !!this.busy; }
  private nextAt = 0;
  constructor(nav: Nav, big: boolean, private readonly every: number, private readonly budget: number) {
    this.a = new FlowSearch(nav, big); this.b = new FlowSearch(nav, big);
  }
  update(tick: number, sim: SimWorld, targets: V3[]) {
    if (!this.busy) {
      if (this.current && tick < this.nextAt) return;
      this.busy = this.current === this.a.field ? this.b : this.a;
      this.busy.begin(sim, targets);
      this.nextAt = tick + this.every;
      if (this.current) return; // seeding was this tick's share
    }
    if (this.busy.run(this.current ? this.budget : Infinity)) { this.current = this.busy.field; this.busy = null; }
  }
}

const built = new Map<MapId, Nav>();
/** Arenas never change, so all rooms on a map use one graph. */
export function getNav(map: GameMap): Nav {
  let n = built.get(map.id);
  if (!n) built.set(map.id, (n = new Nav(map)));
  return n;
}
