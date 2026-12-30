"use client";
import { PLAYER_COLORS } from "@/game/shared/constants";
import { updateSettings, useSettings } from "@/game/client/settings";
import type { Settings } from "@/game/client/contract";

function Slider({ label, value, min, max, step, show, onChange }: { label: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <output>{show}</output>
    </label>
  );
}
export function SettingsForm() {
  const s = useSettings();
  const q: Settings["quality"][] = ["low", "medium", "high"];
  return (
    <div className="settings">
      <Slider label="Mouse sensitivity" value={s.sensitivity} min={0.1} max={4} step={0.05} show={s.sensitivity.toFixed(2)} onChange={(sensitivity) => updateSettings({ sensitivity })} />
      <Slider label="Field of view" value={s.fov} min={55} max={100} step={1} show={`${s.fov}°`} onChange={(fov) => updateSettings({ fov })} />
      <Slider label="Volume" value={s.volume} min={0} max={1} step={0.05} show={`${Math.round(s.volume * 100)}%`} onChange={(volume) => updateSettings({ volume })} />
      <div className="slider">
        <span>Graphics</span>
        <div className="segments">{q.map((x) => <button key={x} type="button" aria-pressed={s.quality === x} onClick={() => updateSettings({ quality: x })}>{x}</button>)}</div>
      </div>
    </div>
  );
}
export function ColorPicker() {
  const { color } = useSettings();
  return (
    <div className="colors" role="radiogroup" aria-label="Scarf colour">
      {PLAYER_COLORS.map((c, i) => (
        <button key={c} type="button" role="radio" aria-checked={c === color} aria-label={`Colour ${i + 1}`} style={{ background: c }} onClick={() => updateSettings({ color: c })} />
      ))}
    </div>
  );
}
export function Controls() {
  const rows: [string, string][] = [
    ["W A S D", "Move"], ["Shift", "Sprint"], ["Space", "Jump"], ["Mouse 1", "Fire"], ["Mouse 2", "Aim"], ["R", "Reload"], ["G", "Grenade"],
    ["1 – 4, wheel", "Weapons"], ["Q", "Last weapon"], ["Tab", "Scores"], ["Enter", "Chat"], ["Esc", "Menu"],
  ];
  return <dl className="controls">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}
