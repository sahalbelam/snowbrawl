// Navigation over the arena, derived from the real colliders: every walkable surface (ground, roofs,
// tower, ledges, ramps) becomes nodes on a 1 m grid, linked where a character can really walk or drop.
import { ARENA } from "../shared/map";
import { CHAR_HEIGHT, BODY_R, MIN_GROUND_Y } from "../shared/constants";
import type { V3 } from "../shared/types";
import { G, ID_QUAT, RAPIER, SimWorld, STATIC_ONLY, groups } from "../shared/world";

const N = ARENA * 2 - 1; // integer coordinates -(ARENA-1) .. ARENA-1
const OFF = ARENA - 1;
const BODIES = groups(0xffff, G.Static | G.Clip);
const STEP = 0.42;
const MAX_DROP = 6;
export const BIG_SCALE = 1.5;

export interface Node { x: number; y: number; z: number; ny: number; big: boolean }
/** Distance-to-goal per node and the neighbour to walk to next (-1 = goal or unreachable). */
export interface Field { dist: Float32Array; next: Int32Array }

export class Nav {
  readonly nodes: Node[] = [];
  private readonly cells: number[][] = Array.from({ length: N * N }, () => []);
  /** Reverse adjacency (who can walk INTO this node), flattened: [from, cost, from, cost...]. Index 0 normal, 1 brute. */
  private readonly into: [number[][], number[][]] = [[], []];
  private heapK = new Float64Array(1 << 16);
  private heapV = new Int32Array(1 << 16);

  constructor() {
    const sim = new SimWorld(); // no props: they move, and zombies shove them aside
    const w = sim.world;
    const small = new RAPIER.Capsule(CHAR_HEIGHT / 2 - BODY_R, BODY_R);
    const big = new RAPIER.Capsule((CHAR_HEIGHT / 2 - BODY_R) * BIG_SCALE, BODY_R * BIG_SCALE);
    const fits = (x: number, feet: number, z: number, isBig: boolean) =>
      !w.intersectionWithShape({ x, y: feet + (CHAR_HEIGHT / 2) * (isBig ? BIG_SCALE : 1), z }, ID_QUAT, isBig ? big : small, undefined, BODIES);
    const down = (x: number, y: number, z: number, len: number) => {
      const h = w.castRay(new RAPIER.Ray({ x, y, z }, { x: 0, y: -1, z: 0 }), len, true, undefined, STATIC_ONLY);
      return h && h.timeOfImpact > 1e-4 ? y - h.timeOfImpact : null;
    };

    for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) {
      const x = ix - OFF, z = iz - OFF, found: Node[] = [], roomy: boolean[] = [];
      w.intersectionsWithRay(new RAPIER.Ray({ x, y: 30, z }, { x: 0, y: -1, z: 0 }), 40, true, (h) => {
        const y = 30 - h.timeOfImpact, ny = h.normal.y;
        if (ny < MIN_GROUND_Y) return true;
        const lift = (r: number) => r * (1 / ny - 1) + 0.05;
        // A second try one step higher accepts spots next to a curb, which bodies roll over.
        const room = (r: number, b: boolean) => fits(x, y + lift(r), z, b) || fits(x, y + STEP, z, b);
        found.push({ x, y, z, ny, big: room(BODY_R * BIG_SCALE, true) });
        roomy.push(room(BODY_R, false));
        return true;
      }, undefined, STATIC_ONLY);
      for (let i = 0; i < found.length; i++) {
        // Skip surfaces that are buried under another one (ice over snow, a box standing on the floor).
        if (!roomy[i] || found.some((o) => o.y > found[i].y && o.y - found[i].y < 1.5)) continue;
        this.cells[iz * N + ix].push(this.nodes.length);
        this.nodes.push(found[i]);
      }
    }

    for (const k of [0, 1]) this.into[k] = this.nodes.map(() => []);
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
            if (c > 0) this.into[k][b].push(a, c);
          }
        }
      }
    }
    sim.free();
  }

  /** Node under (or nearest to) a feet position, -1 if there is none close by. */
  find(x: number, y: number, z: number, big = false): number {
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
  private seeds(sim: SimWorld, p: V3, big: boolean): [number, number][] {
    const out: [number, number][] = [];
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

  /** Dijkstra from all targets outwards. */
  flow(sim: SimWorld, targets: V3[], big: boolean, f?: Field): Field {
    const n = this.nodes.length, into = this.into[big ? 1 : 0];
    f ??= { dist: new Float32Array(n), next: new Int32Array(n) };
    f.dist.fill(Infinity); f.next.fill(-1);
    let size = 0;
    const push = (k: number, v: number) => {
      if (size >= this.heapK.length) return;
      let i = size++;
      while (i > 0) { const p = (i - 1) >> 1; if (this.heapK[p] <= k) break; this.heapK[i] = this.heapK[p]; this.heapV[i] = this.heapV[p]; i = p; }
      this.heapK[i] = k; this.heapV[i] = v;
    };
    for (const t of targets) for (const [i, c] of this.seeds(sim, t, big)) if (c < f.dist[i]) { f.dist[i] = c; push(c, i); }
    while (size > 0) {
      const k = this.heapK[0], v = this.heapV[0];
      size--;
      if (size > 0) {
        const lk = this.heapK[size], lv = this.heapV[size];
        let i = 0;
        for (;;) {
          let c = i * 2 + 1;
          if (c >= size) break;
          if (c + 1 < size && this.heapK[c + 1] < this.heapK[c]) c++;
          if (this.heapK[c] >= lk) break;
          this.heapK[i] = this.heapK[c]; this.heapV[i] = this.heapV[c]; i = c;
        }
        this.heapK[i] = lk; this.heapV[i] = lv;
      }
      if (k > f.dist[v] + 1e-4) continue;
      const e = into[v];
      for (let i = 0; i < e.length; i += 2) {
        const a = e[i], d = f.dist[v] + e[i + 1];
        if (d < f.dist[a] - 1e-4) { f.dist[a] = d; f.next[a] = v; push(d, a); }
      }
    }
    return f;
  }
}

let shared: Nav | null = null;
/** The arena never changes, so all rooms use one graph. */
export const getNav = () => (shared ??= new Nav());
