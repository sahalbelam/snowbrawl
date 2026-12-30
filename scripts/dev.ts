// Page on http://localhost:3000 (next dev), game server on port 3001. Ctrl+C stops both.
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
const io = { stdout: "inherit", stderr: "inherit", stdin: "ignore" } as const;
const game = Bun.spawn([process.execPath, "--watch", "game/server/index.ts"], { ...io, env: { ...env, SNOWBRAWL_DEV: "1" } });
const page = Bun.spawn([process.execPath, "--bun", "next", "dev", "-p", "3000"], { ...io, env });
const stop = () => { game.kill(); page.kill(); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
process.on("exit", stop);
await Promise.race([game.exited, page.exited]);
stop();
await Promise.all([game.exited, page.exited]);
export {};
