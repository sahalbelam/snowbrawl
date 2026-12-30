// Collects everything an offline host needs into release/: the page, one server file and bun itself.
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, ".."), rel = join(root, "release");
if (!existsSync(join(root, "out/index.html"))) { console.error('No build found. Run "bun run build" first.'); process.exit(1); }
rmSync(rel, { recursive: true, force: true });
mkdirSync(rel);
cpSync(join(root, "out"), join(rel, "out"), { recursive: true });
const r = await Bun.build({ entrypoints: [join(root, "game/server/index.ts")], target: "bun", outdir: rel, naming: "server.js", minify: false });
if (!r.success) { for (const l of r.logs) console.error(l); process.exit(1); }
const windows = process.platform === "win32", bun = windows ? "bun.exe" : "bun";
cpSync(process.execPath, join(rel, bun), { dereference: true });
chmodSync(join(rel, bun), 0o755);
await Bun.write(join(rel, "start.sh"), `#!/bin/sh\n# Starts the game. Another port: PORT=8080 ./start.sh\ncd "$(dirname "$0")" && exec ./bun server.js\n`);
chmodSync(join(rel, "start.sh"), 0o755);
await Bun.write(join(rel, "start.bat"), `@echo off\r\nrem Needs bun.exe in this folder (see README.txt)\r\ncd /d "%~dp0"\r\nbun.exe server.js\r\npause\r\n`);
await Bun.write(join(rel, "README.txt"), `SNOWBRAWL - offline package (built on ${process.platform}-${process.arch})

1. Copy this whole folder to ONE computer on the network, the host. Nothing needs to be installed.
2. Linux: run ./start.sh     Windows: put the Windows bun.exe into this folder, then run start.bat
   The included bun program only runs on ${process.platform}-${process.arch}. The rest works on any system.
3. The window lists addresses such as http://192.168.1.20:3000. Open one in Chrome, Edge or
   Firefox on every computer, including the host.

If the others cannot connect, allow TCP port 3000 in the host's firewall
(Ubuntu: sudo ufw allow 3000/tcp). Another port: PORT=8080 ./start.sh
`);
console.log(`Done: ${rel}\nCopy that folder to the host PC and run start.sh.`);
