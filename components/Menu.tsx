"use client";
import { useState } from "react";
import type { Engine } from "@/game/client/engine";
import { useHud } from "@/game/client/store";
import { MAPS } from "@/game/shared/maps";
import { Controls, SettingsForm } from "./Settings";

/** Shown whenever the mouse is free: on joining, after Esc, after switching windows. */
export function Menu({ engine }: { engine: Engine }) {
  const locked = useHud((s) => s.locked), room = useHud((s) => s.room), lan = useHud((s) => s.lan);
  const [help, setHelp] = useState(false);
  if (locked) return null;
  return (
    <div className="menu">
      <button type="button" className="resume" onClick={() => engine.lock()}><strong>Click to play</strong><span>Esc brings the mouse back</span></button>
      <div className="panel menu-panel">
        <h2>{room?.name}</h2>
        {room && <p className="menu-lan">{MAPS[room.map].name}</p>}
        {lan[0] && <p className="menu-lan">Friends join at <code>{/^https?:/.test(lan[0]) ? lan[0] : `http://${lan[0]}`}</code></p>}
        {help ? <Controls /> : <SettingsForm />}
        <div className="menu-actions">
          <button type="button" onClick={() => setHelp(!help)}>{help ? "Settings" : "Controls"}</button>
          <button type="button" className="danger" onClick={() => engine.leaveRoom()}>Leave match</button>
        </div>
      </div>
    </div>
  );
}
