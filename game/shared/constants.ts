// Every number here is used by BOTH the server and the browser. Changing one changes the
// simulation on both sides, which is what keeps client prediction exact.

export const PORT = 3000; // production: page + websocket on this one port
export const DEV_GAME_PORT = 3001; // dev only: next dev is on 3000, the game server here
export const WS_PATH = "/ws";

export const TICK_RATE = 120; // simulation steps per second
export const DT = 1 / TICK_RATE;
export const SNAPSHOT_EVERY = 2; // one snapshot per N ticks -> 60 Hz
export const MAX_REWIND_TICKS = 30; // lag compensation cap (250 ms)
export const HISTORY_TICKS = 64;

export const GRAVITY = 15; // m/s^2, the same for players, crates, grenades and bullets

// The character is two spheres. These are the visual size AND the exact hitbox (scale = 1).
export const BODY_R = 0.6;
export const HEAD_R = 0.31;
export const BODY_Y = 0.6; // centre of body sphere above the feet
export const HEAD_Y = 1.45; // centre of head sphere above the feet
export const EYE_Y = 1.45;
export const CHAR_HEIGHT = HEAD_Y + HEAD_R; // 1.76
export const PLAYER_MASS = 80;

export const WALK_SPEED = 6.4;
export const SPRINT_SPEED = 8.8;
export const AIM_SPEED = 3.6;
export const JUMP_SPEED = 6.3; // -> 1.32 m apex with GRAVITY 15
export const STEP_HEIGHT = 0.4;
export const MIN_GROUND_Y = 0.7; // steepest walkable normal (45.6 deg)
export const FALL_SAFE_SPEED = 13.5; // landing slower than this does no damage
export const FALL_DAMAGE_PER_MS = 9;

export const MAX_HP = 100;
export const MAX_GRENADES = 3;
export const GRENADE_R = 0.13;
export const GRENADE_MASS = 0.6;
export const GRENADE_SPEED = 17;
export const GRENADE_FUSE = 2.0;
export const EXPLOSION_R = 6.5;
export const EXPLOSION_DAMAGE = 120;
export const EXPLOSION_IMPULSE = 900; // N*s at the centre

export const MAX_PLAYERS = 16;
export const FFA_FRAG_LIMIT = 25;
export const FFA_TIME_LIMIT = 600; // s
export const FFA_RESPAWN = 3; // s
export const WAVE_BREAK = 10; // s
export const RESTART_DELAY = 12; // s
export const MAX_LIVE_ZOMBIES = 36;

export const PLAYER_COLORS = ["#ff4d5e", "#3da5ff", "#ffc53d", "#3ddc84", "#b06bff", "#ff8a3d", "#2ee6d6", "#ff6bc1"];
