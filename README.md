# Snowbrawl

A cartoon first-person shooter for the local network. Characters are two plain snowballs, one on top of the other.
One PC hosts, everyone else only needs a browser. Nothing is loaded from the internet.

- **Free for all**: first to 25 kills, 10 minutes.
- **Zombie waves**: one team, each wave is bigger. Fallen players return when the wave is cleared; if everyone falls, it is over.

Three arenas, each 112 x 112 m. Pick one in the lobby; it is shown live behind the menu.

- **Frost Yard**: frozen pond and river, watchtower, cabins, ski jump, ice tunnel.
- **Lost Jungle**: overgrown temple, streams and bridges, linked tree houses, ruins.
- **Neon District**: a rainy city at night with shops, a car park, roofs and skybridges.

## Play

```sh
bun install        # once, needs internet
bun run build      # builds the page into out/
bun run start      # prints the address for the other PCs, e.g. http://192.168.1.15:3000
```

On a laptop with two GPUs, let the browser use the fast one (Linux: start Chrome with
`__NV_PRIME_RENDER_OFFLOAD=1 __GLX_VENDOR_LIBRARY_NAME=nvidia google-chrome`), or lower Graphics in the Esc menu.

Up to 16 players per match, several matches at once. Another port: `PORT=8080 bun run start`.
If other PCs cannot connect, open the port on the host: `sudo ufw allow 3000/tcp`.

### Air-gapped host

```sh
bun run build && bun run package
```

This creates `release/` (about 115 MB) with the page, the server and Bun itself. Copy it to the host by USB stick
and run `./start.sh`. The included Bun only runs on the kind of system it was packaged on; for a Windows host,
put a Windows `bun.exe` in the folder and use `start.bat`.

## Controls

WASD move, Space jump, Shift sprint, left mouse fire, right mouse aim, R reload, G or middle mouse grenade,
1-4 or wheel weapons, Q last weapon, Tab scores, Enter chat, Esc menu.

## Physics

- 120 simulation steps per second on the server, which decides everything. The browser runs the same movement
  code on the same inputs, so your own movement has no delay, and the server corrects it if they ever differ.
- Bullets are projectiles with speed, drop, drag and recoil. Damage follows the energy that is left. They ricochet
  off ice, stone and metal at shallow angles, and push whatever they hit.
- Hitboxes are the two spheres you see. The server rewinds time for each shot, so you hit what you saw.
- Crates, barrels, ice balls and grenades are rigid bodies (Rapier). Collisions with players exchange momentum.
- One gravity for everything: 15 m/s², chosen for a snappier feel than real-world 9.81.

Tuning values: `game/shared/constants.ts`, `weapons.ts`, `maps/`, and `KINDS` (zombies) in `types.ts`.
Server and browser share these files, so rebuild and restart after a change.

### Adding a map

1. Describe it in `game/shared/maps/<id>.ts` with the helpers from `game/shared/map.ts`, and add it to `maps/index.ts` and `MapId`.
2. Give it a look in `game/client/render/themes/<id>.ts` (light, fog, textures, scenery) and add it to `themes/index.ts`.
3. `MAP=<id> bun test tests/maps.test.ts` checks spawns, pads, props, escapes and zombie paths.

## Development

```sh
bun run dev        # page on :3000 with hot reload, game server on :3001
bun test           # physics, netcode, server, AI and navigation
bun run typecheck
```

| Folder | Contents |
| --- | --- |
| `game/shared` | simulation used by both sides: movement, weapons, ballistics, map, protocol |
| `game/server` | web server, matches, combat, zombie AI and navigation |
| `game/client` | prediction, interpolation, input, rendering (`render/`), synthesized audio |
| `app`, `components` | Next.js page, lobby and HUD |
