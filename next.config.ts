import type { NextConfig } from "next";

// The game is a static page: the Bun game server serves `out/` and the websocket on one port, so
// nothing from Next has to run on the (air-gapped) LAN.
const config: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  reactStrictMode: true,
  devIndicators: false,
  agentRules: false, // do not let `next dev` write AGENTS.md into the project
  // Next's built-in check drives TypeScript through its old JS API, which TypeScript 7 (native) does
  // not ship. `bun run typecheck` runs the real compiler over the same files instead.
  typescript: { ignoreBuildErrors: true },
};
export default config;
