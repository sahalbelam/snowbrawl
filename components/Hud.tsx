"use client";
import { memo, useEffect, useRef, useState } from "react";
import type { Engine } from "@/game/client/engine";
import { useHud } from "@/game/client/store";
import { FFA_FRAG_LIMIT } from "@/game/shared/constants";
import { WEAPONS } from "@/game/shared/weapons";

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const cause = (w: number) => (w >= 0 ? WEAPONS[w].name : ({ [-1]: "Explosion", [-2]: "Fell", [-3]: "Zombie", [-4]: "Crushed" } as Record<number, string>)[w] ?? "");

export const Hud = memo(function Hud({ engine }: { engine: Engine }) {
  return (
    <div className="hud">
      <Vignette /><Scope /><Crosshair /><Hitmark /><Hurts />
      <Header /><Feed /><Vitals /><Arms /><Chat engine={engine} /><Banner /><Dead /><Over /><Scores /><Stats />
    </div>
  );
});

function Crosshair() {
  const spread = useHud((s) => s.spread), fov = useHud((s) => s.fov), hide = useHud((s) => !s.alive || s.scoped);
  if (hide) return null;
  // Where the edge of the spread cone lands on screen.
  const gap = Math.max(3, (Math.tan(spread) / Math.tan((fov * Math.PI) / 360)) * (window.innerHeight / 2));
  return <div className="cross" style={{ "--gap": `${gap.toFixed(1)}px` } as React.CSSProperties}><i /><i /><i /><i /><b /></div>;
}
function Scope() {
  const on = useHud((s) => s.scoped && s.alive);
  return on ? <div className="scope"><i /><b /></div> : null;
}
function Hitmark() {
  const h = useHud((s) => s.hitmark);
  return h ? <svg key={h.id} className={`hitmark${h.kill ? " kill" : h.head ? " head" : ""}`} viewBox="-20 -20 40 40" aria-hidden><path d="M-14-14-6-6M14-14 6-6M-14 14-6 6M14 14 6 6" /></svg> : null;
}
function Hurts() {
  const hs = useHud((s) => s.hurts);
  return <>{hs.map((h) => <svg key={h.id} className="hurt" viewBox="-200 -200 400 400" style={{ transform: `translate(-50%,-50%) rotate(${h.angle}rad)` }} aria-hidden><path d="M-58-155A165 165 0 0 1 58-155L44-168A174 174 0 0 0-44-168Z" /></svg>)}</>;
}
function Vignette() {
  const low = useHud((s) => (s.alive ? Math.max(0, 1 - s.hp / 40) : 0));
  return <div className="vignette" style={{ opacity: low }} />;
}

function Header() {
  const g = useHud((s) => s.game), t = useHud((s) => s.timeLeft), roster = useHud((s) => s.roster), you = useHud((s) => s.you);
  if (!g) return null;
  if (g.mode === "zombies") {
    return (
      <div className="header">
        <div className="cell"><small>Wave</small><strong>{g.wave || "–"}</strong></div>
        <div className="cell wide">{g.phase === "break" ? <><small>Next wave in</small><strong>{t}</strong></> : <><small>Zombies left</small><strong>{g.zombiesLeft}</strong></>}</div>
        <div className="cell"><small>Team</small><strong>{roster.filter((r) => r.alive).length}/{roster.length}</strong></div>
      </div>
    );
  }
  const me = roster.find((r) => r.id === you), best = roster.filter((r) => r.id !== you).reduce((m, r) => Math.max(m, r.kills), 0);
  return (
    <div className="header">
      <div className="cell mine"><small>You</small><strong>{me?.kills ?? 0}</strong></div>
      <div className="cell wide"><small>First to {FFA_FRAG_LIMIT}</small><strong>{clock(t)}</strong></div>
      <div className="cell"><small>Best rival</small><strong>{best}</strong></div>
    </div>
  );
}
function Feed() {
  const feed = useHud((s) => s.feed);
  return (
    <ul className="feed">
      {feed.map((f) => (
        <li key={f.id}>{f.killer && <b style={{ color: f.killerColor }}>{f.killer}</b>}<span className={f.head ? "head" : ""}>{cause(f.w)}{f.head ? " · head" : ""}</span><b style={{ color: f.victimColor }}>{f.victim}</b></li>
      ))}
    </ul>
  );
}
function Vitals() {
  const hp = useHud((s) => s.hp), alive = useHud((s) => s.alive), protect = useHud((s) => s.protect);
  if (!alive) return null;
  return (
    <div className={`vitals${hp <= 30 ? " low" : ""}`}>
      <strong>{hp}</strong>
      <div><small>{protect ? "Spawn shield" : "Health"}</small><div className={`bar${protect ? " shield" : ""}`}><i style={{ width: `${Math.min(100, hp)}%` }} /></div></div>
    </div>
  );
}
function Arms() {
  const w = useHud((s) => s.weapon), ammo = useHud((s) => s.ammo), alive = useHud((s) => s.alive), reloading = useHud((s) => s.reloading), nades = useHud((s) => s.grenades);
  if (!alive) return null;
  return (
    <div className="arms">
      <ol>
        {WEAPONS.map((d, i) => <li key={d.name} className={i === w ? "on" : ""}><kbd>{i + 1}</kbd>{d.name}<em>{ammo[i]}</em></li>)}
        <li className={nades ? "nade" : "nade none"}><kbd>G</kbd>Grenades<em>{nades}</em></li>
      </ol>
      <div className={`ammo${ammo[w] <= WEAPONS[w].mag * 0.25 ? " low" : ""}`}>
        <strong>{ammo[w]}</strong><span>/{WEAPONS[w].mag}</span>
        {reloading && <div key={w} className="reload" style={{ animationDuration: `${WEAPONS[w].reload}s` }}>Reloading</div>}
      </div>
    </div>
  );
}
function Banner() {
  const b = useHud((s) => s.banner);
  return b ? <div key={b.id} className="banner"><strong>{b.title}</strong><span>{b.sub}</span></div> : null;
}
function Dead() {
  const alive = useHud((s) => s.alive), mode = useHud((s) => s.mode), t = useHud((s) => s.respawnIn), who = useHud((s) => s.spectating), over = useHud((s) => s.game?.phase === "over");
  if (alive || over) return null;
  return (
    <div className="dead">
      {mode === "ffa" ? <><strong>You fell apart</strong><span>{t > 0 ? `Back in ${t}` : "Rebuilding…"}</span></>
        : who ? <><strong>Watching {who}</strong><span>You return when this wave is cleared. Click for the next teammate.</span></>
          : <><strong>You’re out</strong><span>You return when this wave is cleared</span></>}
    </div>
  );
}
function Table() {
  const roster = useHud((s) => s.roster), you = useHud((s) => s.you), mode = useHud((s) => s.mode);
  const rows = [...roster].sort((a, b) => (mode === "ffa" ? b.kills - a.kills || a.deaths - b.deaths : b.score - a.score));
  return (
    <table>
      <thead><tr><th>Player</th><th>Kills</th><th>Deaths</th><th>Score</th><th>Ping</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id} className={`${r.id === you ? "you" : ""}${r.alive ? "" : " out"}`}><td><i style={{ background: r.color }} />{r.name}</td><td>{r.kills}</td><td>{r.deaths}</td><td>{r.score}</td><td>{r.ping}</td></tr>)}</tbody>
    </table>
  );
}
function Scores() {
  const show = useHud((s) => s.showScores && s.game?.phase !== "over"), name = useHud((s) => s.room?.name ?? "");
  return show ? <div className="scores"><h2>{name}</h2><Table /></div> : null;
}
function Over() {
  const g = useHud((s) => s.game), t = useHud((s) => s.timeLeft);
  if (g?.phase !== "over") return null;
  return (
    <div className="scores over">
      <h1>{g.mode === "ffa" ? (g.winner ? `${g.winner} wins` : "It’s a draw") : `You held out to wave ${g.wave}`}</h1>
      {g.mode === "zombies" && g.bestWave > 0 && <p>Best on this server: wave {g.bestWave}</p>}
      <Table />
      <p>Next match in {t}</p>
    </div>
  );
}
function Stats() {
  const fps = useHud((s) => s.fps), ping = useHud((s) => s.ping);
  return <div className="stats">{fps} fps<span>{ping} ms</span></div>;
}
function Chat({ engine }: { engine: Engine }) {
  const lines = useHud((s) => s.chat), open = useHud((s) => s.chatOpen);
  return (
    <div className="chat">
      <ul>{lines.map((l) => <li key={l.id}><b style={{ color: l.color }}>{l.from}</b>{l.text}</li>)}</ul>
      {open && <ChatBox engine={engine} />}
    </div>
  );
}
function ChatBox({ engine }: { engine: Engine }) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <input ref={ref} value={text} maxLength={140} aria-label="Chat message" placeholder="Say something, Enter to send" onChange={(e) => setText(e.target.value)} onBlur={() => engine.chat("")}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); engine.chat(text); } else if (e.key === "Escape") engine.chat(""); else if (e.key === "Tab") e.preventDefault(); }} />
  );
}
