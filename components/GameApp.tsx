"use client";
import { useEffect, useRef, useState } from "react";
import type { Engine } from "@/game/client/engine";
import { initSettings } from "@/game/client/settings";
import { useHud } from "@/game/client/store";
import { Hud } from "./Hud";
import { Lobby } from "./Lobby";
import { Menu } from "./Menu";

export function GameApp() {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [failed, setFailed] = useState("");
  const screen = useHud((s) => s.screen);

  useEffect(() => {
    initSettings();
    let gone = false, made: Engine | null = null;
    // three.js and Rapier are only ever loaded in the browser, never while prerendering.
    import("@/game/client/engine")
      .then(({ Engine }) => (gone ? null : Engine.create(host.current!, new URLSearchParams(location.search).has("debug"))))
      .then((e) => {
        if (!e) return;
        if (gone) { e.dispose(); return; }
        made = e;
        if (e.debug) (window as unknown as { __game: Engine }).__game = e;
        setEngine(e);
      })
      .catch((e: unknown) => { console.error(e); if (!gone) setFailed(e instanceof Error ? e.message : String(e)); });
    return () => { gone = true; made?.dispose(); setEngine(null); };
  }, []);

  return (
    <main className="app">
      <div className="stage" ref={host} />
      {failed ? (
        <div className="center-card"><h1>The game could not start</h1><p>{failed}</p><p>Snowbrawl needs WebGL 2. Check that hardware acceleration is on in the browser settings, then reload.</p></div>
      ) : !engine ? (
        <div className="center-card"><h1 className="logo">Snowbrawl</h1><p>Loading the arena…</p></div>
      ) : screen === "game" ? (
        <><Hud engine={engine} /><Menu engine={engine} /></>
      ) : (
        <Lobby engine={engine} />
      )}
    </main>
  );
}
