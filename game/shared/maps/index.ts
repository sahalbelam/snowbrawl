import type { GameMap, MapId } from "../map";
import { city } from "./city";
import { frost } from "./frost";
import { jungle } from "./jungle";

export const MAPS: Record<MapId, GameMap> = { frost, jungle, city };
export const MAP_IDS: readonly MapId[] = ["frost", "jungle", "city"];
export const isMapId = (x: unknown): x is MapId => typeof x === "string" && (MAP_IDS as readonly string[]).includes(x);
