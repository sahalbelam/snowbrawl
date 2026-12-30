// Tiling canvas textures and the neon sign atlas of the night city.
import type * as THREE from "three";
import type { Sign } from "../../../shared/maps/city";
import { canvasTex, tiled } from "../toon";

type C = CanvasRenderingContext2D;
const blob = (c: C, x: number, y: number, w: number, h: number, a: number) => { c.beginPath(); c.ellipse(x, y, w, h, a, 0, 7); c.fill(); };

export const asphaltTex = () => canvasTex(1024, 1024, (c, r) => {
  c.fillStyle = "#5a628f"; c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 26; i++) { const x = r() * 1024, y = r() * 1024, w = 50 + r() * 120, h = 20 + r() * 50, a = r() * 3; c.fillStyle = i % 2 ? "rgba(70,78,122,0.5)" : "rgba(104,114,160,0.35)"; tiled(c, 1024, x, y, w, (p, q) => blob(c, p, q, w, h, a)); }
  for (let i = 0; i < 9; i++) { // puddles with a sharp cartoon shine
    const x = r() * 1024, y = r() * 1024, w = 40 + r() * 60, h = w * (0.35 + r() * 0.2);
    tiled(c, 1024, x, y, w * 1.4, (p, q) => {
      c.fillStyle = "#4a5fa8"; blob(c, p, q, w, h, 0); blob(c, p + w * 0.6, q + h * 0.5, w * 0.5, h * 0.6, 0);
      c.fillStyle = "#7f9be0"; blob(c, p - w * 0.15, q - h * 0.15, w * 0.6, h * 0.42, 0); c.fillStyle = "#c2d6ff"; blob(c, p - w * 0.3, q - h * 0.35, w * 0.22, h * 0.12, 0);
    });
  }
  c.strokeStyle = "rgba(44,50,86,0.65)"; c.lineWidth = 3; c.lineCap = "round";
  for (let i = 0; i < 16; i++) { const x = r() * 1024, y = r() * 1024, a = r() * 6, l = 24 + r() * 40, b = a + (r() - 0.5) * 2; tiled(c, 1024, x, y, 110, (p, q) => { c.beginPath(); c.moveTo(p, q); c.lineTo(p + Math.cos(a) * l, q + Math.sin(a) * l); c.lineTo(p + Math.cos(a) * l + Math.cos(b) * l * 0.7, q + Math.sin(a) * l + Math.sin(b) * l * 0.7); c.stroke(); }); }
  for (let i = 0; i < 260; i++) { c.fillStyle = i % 2 ? "rgba(140,150,196,0.5)" : "rgba(52,58,96,0.6)"; c.fillRect(r() * 1020, r() * 1020, 3, 3); }
}, 21);

export const pavingTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#5e6796"; c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const l = 142 + r() * 22; c.fillStyle = `rgb(${l - 4},${l + 4},${l + 42})`; c.beginPath(); c.roundRect(x * 128 + 4, y * 128 + 4, 120, 120, 8); c.fill();
    c.fillStyle = "rgba(255,255,255,0.18)"; c.fillRect(x * 128 + 10, y * 128 + 8, 108, 5);
    c.fillStyle = "rgba(94,104,158,0.45)"; for (let i = 0; i < 4; i++) c.fillRect(x * 128 + 14 + r() * 92, y * 128 + 22 + r() * 84, 4 + r() * 9, 3);
    if (r() < 0.2) { c.strokeStyle = "rgba(94,104,158,0.6)"; c.lineWidth = 3; const a = x * 128 + 30 + r() * 50, b = y * 128 + 6; c.beginPath(); c.moveTo(a, b); c.lineTo(a + 12, b + 26); c.lineTo(a + 2, b + 48); c.stroke(); }
  }
}, 22);

export const concreteTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#b9c0e2"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16; i++) { const x = r() * 512, y = r() * 512, w = 30 + r() * 60; c.fillStyle = i % 2 ? "rgba(150,158,206,0.4)" : "rgba(222,228,250,0.4)"; tiled(c, 512, x, y, w, (p, q) => blob(c, p, q, w, w * 0.35, 0)); }
  c.fillStyle = "rgba(84,92,146,0.75)"; for (const p of [0, 256]) { c.fillRect(0, p, 512, 5); c.fillRect(p, 0, 5, 512); }
  c.fillStyle = "rgba(255,255,255,0.4)"; for (const p of [5, 261]) c.fillRect(0, p, 512, 4);
  c.fillStyle = "rgba(84,92,146,0.8)"; for (const x of [28, 228, 284, 484]) for (const y of [28, 228, 284, 484]) blob(c, x, y, 6, 6, 0);
}, 23);

export const brickTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#6f5d8c"; c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 12; y++) for (let x = -1; x < 6; x++) {
    const hh = 512 / 12, k = ((x + 6) % 6) * 13 + y * 7, l = ((k * 37) % 11) / 11, px = x * 85.33 + (y % 2 ? 42.67 : 0);
    if (x === -1 && !(y % 2)) continue;
    c.fillStyle = `rgb(${196 + l * 34},${146 + l * 26},${166 + l * 26})`; c.beginPath(); c.roundRect(px + 3, y * hh + 3, 79, hh - 6, 5); c.fill();
    c.fillStyle = "rgba(255,240,250,0.28)"; c.fillRect(px + 8, y * hh + 6, 68, 4);
  }
  void r;
}, 24);

export const metalTex = () => canvasTex(256, 256, (c, r) => {
  c.fillStyle = "#f0ebea"; c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) { c.fillStyle = "rgba(110,122,178,0.42)"; c.fillRect(i * 64 + 40, 0, 14, 256); c.fillStyle = "rgba(255,255,255,0.65)"; c.fillRect(i * 64 + 54, 0, 5, 256); }
  c.fillStyle = "rgba(110,122,178,0.5)"; c.fillRect(0, 0, 256, 5);
  for (let i = 0; i < 7; i++) { c.fillStyle = "rgba(130,120,170,0.3)"; c.fillRect(r() * 240, r() * 240, 4 + r() * 22, 4); }
}, 25);

export const plankTex = () => canvasTex(512, 512, (c, r) => {
  for (let i = 0; i < 4; i++) {
    const y = i * 128, k = 0.92 + r() * 0.12; c.fillStyle = `rgb(${222 * k},${166 * k},${132 * k})`; c.fillRect(0, y, 512, 128);
    c.fillStyle = "rgba(255,232,206,0.45)"; c.fillRect(0, y + 5, 512, 6);
    c.strokeStyle = "rgba(128,76,82,0.4)"; c.lineWidth = 4; c.lineCap = "round";
    for (let j = 0; j < 5; j++) { const x = r() * 400, yy = y + 28 + r() * 76, l = 50 + r() * 100; c.beginPath(); c.moveTo(x, yy); c.bezierCurveTo(x + l * 0.3, yy - 7, x + l * 0.6, yy + 7, x + l, yy); c.stroke(); }
    c.fillStyle = "#6b4152"; c.fillRect(0, y + 122, 512, 6); c.fillRect((i * 190 + 60) % 512, y, 6, 128);
  }
}, 26);

export const glassTex = () => canvasTex(256, 256, (c) => {
  c.fillStyle = "#6f9fe6"; c.fillRect(0, 0, 256, 256);
  for (const [x, w, a] of [[20, 34, 0.5], [70, 12, 0.6], [150, 50, 0.35], [214, 10, 0.6]] as const) for (const o of [-256, 0, 256]) { c.fillStyle = `rgba(214,240,255,${a})`; c.beginPath(); c.moveTo(x + o + 128, 0); c.lineTo(x + o + 128 + w, 0); c.lineTo(x + o - 128 + w, 256); c.lineTo(x + o - 128, 256); c.fill(); }
}, 27);

export const waterTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#4fc4e8"; c.fillRect(0, 0, 512, 512); c.lineCap = "round";
  for (let i = 0; i < 40; i++) { const x = r() * 512, y = r() * 512, l = 20 + r() * 50; c.strokeStyle = i % 3 ? "rgba(190,246,255,0.75)" : "rgba(40,130,210,0.6)"; c.lineWidth = 5; tiled(c, 512, x, y, 80, (p, q) => { c.beginPath(); c.moveTo(p, q); c.quadraticCurveTo(p + l / 2, q - 14, p + l, q); c.stroke(); }); }
}, 28);

export const dirtTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#9a7f92"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 50; i++) { const x = r() * 512, y = r() * 512, w = 10 + r() * 46; c.fillStyle = i % 2 ? "rgba(122,96,122,0.55)" : "rgba(188,160,166,0.45)"; tiled(c, 512, x, y, w, (p, q) => blob(c, p, q, w, w * 0.5, 0)); }
}, 29);

/** Distant facade: a grid of 8 x 16 windows, a third of them lit. */
export const skylineTex = (seed: number) => canvasTex(256, 512, (c, r) => {
  c.fillStyle = "#4c5596"; c.fillRect(0, 0, 256, 512);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const q = r(); c.fillStyle = q < 0.2 ? "#ffd98a" : q < 0.29 ? "#ffb26b" : q < 0.36 ? "#8fe6ff" : q < 0.4 ? "#ff9be0" : "#39417c"; c.fillRect(x * 32 + 8, y * 32 + 7, 16, 19);
  }
}, seed);

/** Soft round spot, white on black, for additive light. */
export const glowTex = () => canvasTex(128, 128, (c) => {
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of [[0, 1], [0.25, 0.72], [0.5, 0.36], [0.75, 0.1], [1, 0]] as const) g.addColorStop(t, `rgba(255,255,255,${a})`);
  c.fillStyle = "#000"; c.fillRect(0, 0, 128, 128); c.fillStyle = g; c.fillRect(0, 0, 128, 128);
}, 1, false);

// ---- neon signs ----
const path = (c: C, kind: string, w: number, h: number) => {
  const s = Math.min(w, h) * 0.34; c.beginPath();
  switch (kind) {
    case "bolt": [[0.25, -1.1], [-0.65, 0.15], [-0.05, 0.15], [-0.25, 1.1], [0.65, -0.2], [0.05, -0.2]].forEach(([x, y], i) => (i ? c.lineTo(x * s, y * s) : c.moveTo(x * s, y * s))); c.closePath(); break;
    case "star": for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, q = i % 2 ? s * 0.48 : s * 1.1; if (i) c.lineTo(Math.cos(a) * q, Math.sin(a) * q); else c.moveTo(Math.cos(a) * q, Math.sin(a) * q); } c.closePath(); break;
    case "ring": for (const q of [1.05, 0.68, 0.3]) { c.moveTo(q * s, 0); c.arc(0, 0, q * s, 0, 7); } break;
    case "waves": for (const y of [-0.6, 0, 0.6]) { const L = w * 0.34; c.moveTo(-L, y * s); for (let i = 1; i <= 24; i++) c.lineTo(-L + (i / 24) * 2 * L, y * s + Math.sin((i / 24) * Math.PI * 4) * s * 0.24); } break;
    case "arrows": { const n = Math.max(2, Math.floor(w / h) - 1); for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * h * 0.78; c.moveTo(x - s * 0.4, -s * 0.7); c.lineTo(x + s * 0.4, 0); c.lineTo(x - s * 0.4, s * 0.7); } }
  }
};
export interface SignAtlas { tex: THREE.CanvasTexture; uv(i: number): [number, number, number, number] }
/** Every sign gets a cell of one texture, drawn as glowing tubes on a dark board. */
export function signAtlas(signs: Sign[]): SignAtlas {
  const cols = 4, cw = 512, rows = Math.ceil(signs.length / cols), ch = 256;
  const tex = canvasTex(cols * cw, rows * ch, (c) => {
    c.lineJoin = c.lineCap = "round"; c.textAlign = "center"; c.textBaseline = "middle";
    signs.forEach((s, i) => {
      const k = Math.min(cw / s.w, ch / s.h), w = s.w * k, h = s.h * k; // same scale both ways, then stretched to the cell
      c.save(); c.translate((i % cols) * cw, Math.floor(i / cols) * ch); c.beginPath(); c.rect(0, 0, cw, ch); c.clip();
      c.fillStyle = "#171a3d"; c.fillRect(0, 0, cw, ch); c.scale(cw / w, ch / h); c.translate(w / 2, h / 2);
      const m = Math.min(w, h), tube = (col: string, lw: number, f: () => void) => { c.shadowColor = col; c.shadowBlur = m * 0.14; c.strokeStyle = col; c.lineWidth = lw; f(); f(); c.shadowBlur = 0; c.strokeStyle = "rgba(255,255,255,0.92)"; c.lineWidth = lw * 0.36; f(); };
      tube(s.color2, m * 0.045, () => { c.beginPath(); c.roundRect(-w / 2 + m * 0.07, -h / 2 + m * 0.07, w - m * 0.14, h - m * 0.14, m * 0.16); c.stroke(); });
      if (s.kind.startsWith("text:")) {
        const t = s.kind.slice(5); let f = h * 0.62; c.font = `900 ${f}px system-ui, "Segoe UI", sans-serif`; const tw = c.measureText(t).width; if (tw > w * 0.84) { f *= (w * 0.84) / tw; c.font = `900 ${f}px system-ui, "Segoe UI", sans-serif`; }
        tube(s.color, f * 0.1, () => c.strokeText(t, 0, f * 0.05));
      } else tube(s.color, m * 0.06, () => { path(c, s.kind, w, h); c.stroke(); });
      c.restore();
    });
  }, 1, false);
  return { tex, uv: (i) => { const x = i % cols, y = Math.floor(i / cols); return [x / cols + 0.001, 1 - (y + 1) / rows + 0.001, (x + 1) / cols - 0.001, 1 - y / rows - 0.001]; } };
}
