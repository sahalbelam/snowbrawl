// The one-way street from the engine to React. The engine calls set() every frame; components only
// re-render when the slice they select changes.
import { useSyncExternalStore } from "react";
import type { HudState } from "./contract";

export interface Hud extends HudState {
  ready: boolean; // engine is running
  chatOpen: boolean;
  debug: boolean;
  fov: number; // current vertical fov in degrees including zoom, for the crosshair
}
export const INITIAL: Hud = {
  screen: "connecting", connected: false, lan: [], rooms: [], error: "", map: "frost", room: null, mode: "ffa", you: 0, locked: false,
  alive: false, respawnIn: 0, spectating: "", hp: 100, weapon: 0, ammo: [0, 0, 0, 0], reloading: false, grenades: 0, protect: false,
  spread: 0, aiming: false, scoped: false, game: null, timeLeft: 0, roster: [], feed: [], chat: [], banner: null, hitmark: null, hurts: [],
  ping: 0, fps: 0, showScores: false, ready: false, chatOpen: false, debug: false, fov: 74,
};
let state = INITIAL;
const subs = new Set<() => void>();

const same = (a: unknown, b: unknown) =>
  Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => Object.is(x, b[i])));

export const hud = {
  get: () => state,
  set(p: Partial<Hud>) {
    for (const k in p) {
      if (same(state[k as keyof Hud], p[k as keyof Hud])) continue;
      state = { ...state, ...p };
      for (const f of subs) f();
      return;
    }
  },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};
/** `sel` must return a primitive or a reference held in the store, never a fresh object. */
export function useHud<T>(sel: (s: Hud) => T): T {
  return useSyncExternalStore(hud.subscribe, () => sel(state), () => sel(INITIAL));
}
