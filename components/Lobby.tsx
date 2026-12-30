"use client";
import { useState } from "react";
import type { Engine } from "@/game/client/engine";
import { updateSettings, useSettings } from "@/game/client/settings";
import { useHud } from "@/game/client/store";
import { MAPS, MAP_IDS } from "@/game/shared/maps";
import { ColorPicker, Controls, SettingsForm } from "./Settings";

export function Lobby({ engine }: { engine: Engine }) {
  const { name, color } = useSettings();
  const connected = useHud((s) => s.connected), rooms = useHud((s) => s.rooms), lan = useHud((s) => s.lan), error = useHud((s) => s.error), map = useHud((s) => s.map);
  const [tab, setTab] = useState<"controls" | "settings">("controls");
  return (
    <div className="lobby">
      <header>
        <h1 className="logo">Snowbrawl</h1>
        <p className={connected ? "link ok" : "link"} role="status">{connected ? "Connected" : "Connecting to the game server…"}</p>
      </header>

      <section className="panel me">
        <h2>You</h2>
        <div className="me-row">
          <svg className="avatar" viewBox="0 0 80 110" aria-hidden><circle cx="40" cy="72" r="34" /><circle cx="40" cy="22" r="18" /><rect x="22" y="34" width="36" height="9" rx="4.5" fill={color} /></svg>
          <div>
            <label className="field"><span>Name</span><input value={name} maxLength={16} spellCheck={false} autoComplete="off" onChange={(e) => updateSettings({ name: e.target.value })} /></label>
            <ColorPicker />
          </div>
        </div>
        <h2 id="map-label">Map</h2>
        <div className="maps" role="radiogroup" aria-labelledby="map-label">
          {MAP_IDS.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={map === id} className={`map ${id}`} onClick={() => engine.previewMap(id)}>
              {MAPS[id].name}
            </button>
          ))}
        </div>
        <p className="map-blurb">{MAPS[map].blurb}</p>
        <h2>Start a match</h2>
        <button className="mode ffa" type="button" disabled={!connected} onClick={() => engine.createRoom("ffa")}>
          <strong>Free for all</strong><span>Everyone against everyone. First to 25.</span>
        </button>
        <button className="mode zed" type="button" disabled={!connected} onClick={() => engine.createRoom("zombies")}>
          <strong>Zombie waves</strong><span>One team. Each wave is bigger than the last.</span>
        </button>
      </section>

      <section className="panel rooms">
        <h2>Open matches</h2>
        {error && <p className="error" role="alert">{error}</p>}
        {rooms.length === 0 ? (
          <p className="empty">{connected ? "Nobody is playing yet. Start a match and it will show up here for everyone on the network." : "Matches appear here once the server answers."}</p>
        ) : (
          <ul>
            {rooms.map((r) => (
              <li key={r.id}>
                <span className={`tag ${r.mode}`}>{r.mode === "ffa" ? "FFA" : "Zombies"}</span>
                <span className="room-name">{r.name}</span>
                <span className="room-meta">{MAPS[r.map].name} · {r.mode === "zombies" && r.wave > 0 ? `Wave ${r.wave} · ` : ""}{r.players}/{r.max}</span>
                <button type="button" disabled={!connected || r.players >= r.max} onClick={() => engine.joinRoom(r.id)}>{r.players >= r.max ? "Full" : "Join"}</button>
              </li>
            ))}
          </ul>
        )}
        {lan.length > 0 && (
          <div className="invite">
            <span>Friends on this network open</span>
            {lan.map((u) => <code key={u}>{/^https?:/.test(u) ? u : `http://${u}`}</code>)}
          </div>
        )}
      </section>

      <section className="panel help">
        <div className="tabs" role="tablist">
          {(["controls", "settings"] as const).map((t) => <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
        </div>
        {tab === "controls" ? <Controls /> : <SettingsForm />}
      </section>
    </div>
  );
}
