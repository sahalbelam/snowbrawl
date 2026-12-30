// What a map looks like. arena.ts draws the map's pieces, pads, pickups and shadows for every map;
// a theme (see themes/) supplies light, fog, surface textures and everything that is only decoration.
import * as THREE from "three";
import type { GameMap, Mat } from "../../shared/map";
import { RAPIER, STATIC_ONLY, type SimWorld } from "../../shared/world";

export interface SurfaceDef {
  tex: (() => THREE.Texture) | null; // must tile
  metres: number; // size of one texture repeat
  color?: THREE.ColorRepresentation;
  emissive?: THREE.ColorRepresentation; emissiveIntensity?: number;
  transparent?: number; // opacity below 1
}
export interface ThemeScene {
  root: THREE.Object3D;
  update(dt: number, time: number, cam: THREE.Vector3, pointScale: number): void; // pointScale: gl_PointSize of 1 m at 1 m
  quality(q: "low" | "medium" | "high"): void; // may thin out weather, never anything a player could hide behind
}
export interface ThemeCtx {
  map: GameMap;
  sim: SimWorld;
  /** Registers something to be disposed with the arena; returns it. */
  own<T extends { dispose(): void }>(x: T): T;
  /** Height of the highest solid surface, for rain and snow that must not fall indoors: r = metres, uv = xz / (2 * half) + 0.5. */
  roof(): THREE.DataTexture;
}
export interface Theme {
  light: { dir: THREE.Vector3; color: string; intensity: number; sky: string; ground: string; hemi: number };
  fog: { color: string; near: number; far: number };
  foot: string; // tint of walls near the ground (cheap ambient occlusion)
  dust: string; // colour of the burst when a zombie rises
  snowCaps: boolean; // snow on top of stone and dripping over edges
  gun: { sun: number; hemi: number }; // light on the first-person weapon
  surfaces: Partial<Record<Mat, SurfaceDef>>;
  /** Sky, scenery outside the walls, decoration inside, weather. */
  build(ctx: ThemeCtx): ThemeScene;
}

export function roofTexture(sim: SimWorld): THREE.DataTexture {
  const { half } = sim.map, n = half * 4, d = new Float32Array(n * n), ray = new RAPIER.Ray({ x: 0, y: 60, z: 0 }, { x: 0, y: -1, z: 0 });
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    ray.origin.x = (x + 0.5) / 2 - half; ray.origin.z = (z + 0.5) / 2 - half;
    const h = sim.world.castRay(ray, 70, true, undefined, STATIC_ONLY);
    d[z * n + x] = h ? 60 - h.timeOfImpact : 0;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RedFormat, THREE.FloatType); // nearest filtering: float textures need no extension
  t.needsUpdate = true;
  return t;
}
