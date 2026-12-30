import type { MapId } from "../../../shared/map";
import type { Theme } from "../theme";
import { cityTheme } from "./city";
import { frostTheme } from "./frost";
import { jungleTheme } from "./jungle";

export const THEMES: Record<MapId, Theme> = { frost: frostTheme, jungle: jungleTheme, city: cityTheme };
