// Player settings, persisted in localStorage. Safe to import during prerendering.
import { useSyncExternalStore } from "react";
import { PLAYER_COLORS } from "../shared/constants";
import { isMapId } from "../shared/maps";
import type { Settings } from "./contract";

const KEY = "snowbrawl.settings";
const DEFAULTS: Settings = { sensitivity: 1, fov: 74, volume: 0.7, quality: "high", name: "", color: PLAYER_COLORS[1], map: "frost" };
let current: Settings = DEFAULTS;
let loaded = false;
const subs = new Set<() => void>();

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

/** Reads localStorage once (browser only) and invents a name and colour for new players. */
export function loadSettings(): Settings {
  if (loaded || typeof window === "undefined") return current;
  loaded = true;
  let raw: Partial<Settings> = {};
  try { raw = (JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {}) as Partial<Settings>; } catch { /* blocked or corrupt storage: use defaults */ }
  const words = ["Frosty", "Slush", "Blizzard", "Flake", "Glacier", "Sleet", "Powder", "Yeti", "Icicle", "Drift"];
  const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
  current = {
    sensitivity: num(raw.sensitivity, 0.05, 5, DEFAULTS.sensitivity),
    fov: num(raw.fov, 55, 100, DEFAULTS.fov),
    volume: num(raw.volume, 0, 1, DEFAULTS.volume),
    quality: raw.quality === "low" || raw.quality === "medium" ? raw.quality : "high",
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.slice(0, 16) : pick(words) + Math.floor(10 + Math.random() * 90),
    color: typeof raw.color === "string" && PLAYER_COLORS.includes(raw.color) ? raw.color : pick(PLAYER_COLORS),
    map: isMapId(raw.map) ? raw.map : "frost",
  };
  save();
  return current;
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(current)); } catch { /* private mode: keep in memory */ } }

export const getSettings = () => current;
export function updateSettings(p: Partial<Settings>) {
  current = { ...current, ...p };
  save();
  for (const f of subs) f();
}
export function onSettings(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; }
export const useSettings = () => useSyncExternalStore(onSettings, getSettings, () => DEFAULTS);
/** Called from an effect after hydration, so the prerendered HTML and first client render agree. */
export function initSettings() { loadSettings(); for (const f of subs) f(); }
