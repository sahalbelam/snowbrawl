// Canvas textures for the jungle. The first group tiles; the second has transparent gaps (alphaTest).
import type * as THREE from "three";
import { ClampToEdgeWrapping } from "three";
import type { GameMap } from "../../../shared/map";
import { STREAM, STREAM_R } from "../../../shared/maps/jungle";
import { canvasTex, tiled } from "../toon";

type C = CanvasRenderingContext2D;
type R = () => number;
const pick = (r: R, a: string[]) => a[Math.floor(r() * a.length)];
/** Pointed leaf from (x, y) along `a`, with a midrib. */
function leaf(c: C, x: number, y: number, l: number, w: number, a: number, col: string, rib = "") {
  c.save(); c.translate(x, y); c.rotate(a);
  c.fillStyle = col; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(l * 0.4, -w, l, 0); c.quadraticCurveTo(l * 0.4, w, 0, 0); c.fill();
  if (rib) { c.strokeStyle = rib; c.lineWidth = Math.max(1, w * 0.16); c.beginPath(); c.moveTo(0, 0); c.lineTo(l * 0.8, 0); c.stroke(); }
  c.restore();
}

export const grassTex = () => canvasTex(1024, 1024, (c, r) => {
  c.fillStyle = "#74ab45"; c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 46; i++) {
    const x = r() * 1024, y = r() * 1024, w = 50 + r() * 110, h = w * (0.35 + r() * 0.4), a = r() * 3;
    c.fillStyle = i % 2 ? "rgba(96,150,58,0.5)" : "rgba(156,196,80,0.4)";
    tiled(c, 1024, x, y, w, (p, q) => { c.beginPath(); c.ellipse(p, q, w, h, a, 0, 7); c.fill(); });
  }
  c.lineCap = "round";
  for (let i = 0; i < 300; i++) {
    const x = r() * 1024, y = r() * 1024, col = pick(r, ["#4a9446", "#86c758", "#3f873f", "#9bd45f"]), n = 2 + Math.floor(r() * 3);
    tiled(c, 1024, x, y, 26, (p, q) => { for (let k = 0; k < n; k++) leaf(c, p + k * 5, q, 13 + k * 3, 3, -1.9 + k * 0.42, col); });
  }
}, 21);

export const mossStoneTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#837f68"; c.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 2; x++) {
    const px = x * 256 + (y % 2 ? 128 : 0), l = r() * 20;
    for (const o of [0, -512]) {
      c.fillStyle = `rgb(${196 + l},${188 + l},${156 + l * 0.8})`; c.beginPath(); c.roundRect(px + o + 5, y * 128 + 5, 246, 118, 13); c.fill();
      c.fillStyle = "rgba(255,250,214,0.45)"; c.fillRect(px + o + 14, y * 128 + 9, 226, 7);
      c.fillStyle = "rgba(92,88,66,0.2)"; c.fillRect(px + o + 10, y * 128 + 104, 236, 15);
    }
  }
  for (let i = 0; i < 20; i++) { // moss creeping out of the joints
    const x = r() * 512, y = Math.floor(r() * 4) * 128 + (r() - 0.3) * 16, w = 22 + r() * 40;
    c.fillStyle = i % 3 ? "rgba(112,160,74,0.75)" : "rgba(142,186,86,0.8)";
    tiled(c, 512, x, y, w, (p, q) => { for (let k = 0; k < 5; k++) { c.beginPath(); c.arc(p + (k - 2) * w * 0.32, q + (k % 2) * 7, w * (0.24 - Math.abs(k - 2) * 0.04), 0, 7); c.fill(); } });
  }
  c.strokeStyle = "rgba(92,84,62,0.55)"; c.lineWidth = 3; c.lineCap = "round";
  for (let i = 0; i < 8; i++) { const x = 30 + r() * 440, y = 30 + r() * 440; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 9 + r() * 12, y + 14); c.lineTo(x + 6 + r() * 26, y + 26); c.stroke(); }
}, 22);

export const barkTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#96673f"; c.fillRect(0, 0, 512, 512); c.lineCap = "round";
  for (let i = 0; i < 74; i++) {
    const x = r() * 512, y = r() * 512, l = 70 + r() * 170, w = 5 + r() * 9;
    c.strokeStyle = pick(r, ["rgba(94,58,36,0.75)", "rgba(94,58,36,0.6)", "rgba(188,138,86,0.75)", "rgba(120,78,48,0.8)"]); c.lineWidth = w;
    tiled(c, 512, x, y, l, (p, q) => { c.beginPath(); c.moveTo(p, q - l / 2); c.bezierCurveTo(p + 9, q - l / 6, p - 9, q + l / 6, p + 3, q + l / 2); c.stroke(); });
  }
  for (let i = 0; i < 7; i++) { const x = r() * 512, y = r() * 512, w = 16 + r() * 22; c.fillStyle = "rgba(118,164,78,0.75)"; tiled(c, 512, x, y, w * 2, (p, q) => { for (const [a, b] of [[0, 0], [w * 0.7, 6], [-w * 0.6, 10]]) { c.beginPath(); c.arc(p + a, q + b, w * 0.6, 0, 7); c.fill(); } }); }
}, 23);

export const plankTex = () => canvasTex(512, 512, (c, r) => {
  for (let i = 0; i < 4; i++) {
    const y = i * 128, k = 0.92 + r() * 0.12;
    c.fillStyle = `rgb(${206 * k},${150 * k},${88 * k})`; c.fillRect(0, y, 512, 128); c.fillStyle = "rgba(255,232,168,0.4)"; c.fillRect(0, y + 5, 512, 6);
    c.strokeStyle = "rgba(122,74,38,0.45)"; c.lineWidth = 4; c.lineCap = "round";
    for (let j = 0; j < 5; j++) { const x = r() * 400, q = y + 26 + r() * 78, l = 50 + r() * 90; c.beginPath(); c.moveTo(x, q); c.bezierCurveTo(x + l * 0.3, q - 7, x + l * 0.6, q + 7, x + l, q); c.stroke(); }
    c.fillStyle = "#5f3c22"; c.fillRect(0, y + 121, 512, 7); const jx = (i * 170 + 40) % 512; c.fillRect(jx, y, 6, 128);
    for (const dx of [-16, 22]) for (const dy of [30, 96]) { c.beginPath(); c.arc(jx + dx, y + dy, 5, 0, 7); c.fill(); }
  }
}, 24);

export const thatchTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#8a9a3e"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) { const x = r() * 512, y = r() * 512, col = pick(r, ["#a9b24a", "#c5be5a", "#74883a", "#93a044", "#d8cb6c"]), a = 1.2 + r() * 0.7; tiled(c, 512, x, y, 90, (p, q) => leaf(c, p, q, 84, 10, a, col, "rgba(80,92,40,0.5)")); }
}, 25);

export const bedTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#6fa58f"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) { const x = r() * 512, y = r() * 512, w = 9 + r() * 22, a = r() * 3; c.fillStyle = pick(r, ["#8bbda2", "#5d9484", "#a5cdb0", "#548a7c"]); tiled(c, 512, x, y, w, (p, q) => { c.beginPath(); c.ellipse(p, q, w, w * 0.7, a, 0, 7); c.fill(); }); }
}, 26);

export const mudTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#85603c"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 26; i++) { const x = r() * 512, y = r() * 512, w = 20 + r() * 50; c.fillStyle = i % 3 ? "rgba(106,74,46,0.6)" : "rgba(196,164,112,0.35)"; tiled(c, 512, x, y, w, (p, q) => { c.beginPath(); c.ellipse(p, q, w, w * 0.45, 0.2, 0, 7); c.fill(); }); }
}, 27);

/** Leaf dabs for tree crowns; near white so that the vertex colour decides the hue. */
export const crownTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#e2ead2"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 230; i++) { const x = r() * 512, y = r() * 512, l = 26 + r() * 26, a = 0.7 + r() * 1.8, col = pick(r, ["#ffffff", "#f8ffe0", "#bccfa8", "#a9c296"]); tiled(c, 512, x, y, l, (p, q) => leaf(c, p, q, l, l * 0.42, a, col)); }
}, 28);

// ---- with gaps
const GREENS = ["#4f9a45", "#6db651", "#3f853f", "#8cca5c", "#5aa84a"];
function vine(c: C, r: R, x: number, y0: number, len: number, size: number) {
  c.strokeStyle = "#3c6b35"; c.lineWidth = size * 0.22; c.lineCap = "round"; c.beginPath(); c.moveTo(x, y0);
  const ph = r() * 6, pt = (t: number) => [x + Math.sin(ph + t * 0.05) * size * 0.7, y0 + t] as const;
  for (let t = 0; t <= len; t += 5) c.lineTo(...pt(t));
  c.stroke();
  for (let t = 0, k = 0; t <= len; t += size * 0.62, k++) { const [a, b] = pt(t), s = size * (1.15 - 0.45 * (t / len)); leaf(c, a, b, s, s * 0.42, k % 2 ? 0.5 + r() * 0.4 : 2.3 + r() * 0.4, pick(r, GREENS), "rgba(35,80,40,0.45)"); }
}
/** Repeats sideways only, or the top row would bleed into the lower edge. */
const hanging = (t: THREE.CanvasTexture) => { t.wrapT = ClampToEdgeWrapping; return t; };
/** Hanging over an edge: closed foliage at the top, single vines below. */
export const dripTex = () => hanging(canvasTex(1024, 256, (c, r) => {
  for (let i = 0; i < 26; i++) { const x = 24 + (i / 26) * 976; vine(c, r, x, 0, 60 + r() ** 1.6 * 165, 26); }
  for (let i = 0; i < 190; i++) { const x = r() * 1024, y = r() * 40; for (const o of [-1024, 0, 1024]) leaf(c, x + o, y - 6, 34, 13, 0.6 + ((i * 7) % 10) * 0.2, GREENS[i % 5], "rgba(35,80,40,0.4)"); }
}, 31));
/** Ivy for the arena wall, one repeat = the full wall height. */
export const ivyTex = () => hanging(canvasTex(1024, 512, (c, r) => {
  for (let i = 0; i < 30; i++) vine(c, r, 30 + (i / 30) * 965, r() < 0.7 ? 0 : r() * 200, 150 + r() * 350, 34);
  for (let i = 0; i < 260; i++) { const x = r() * 1024, y = r() ** 2 * 230; for (const o of [-1024, 0, 1024]) leaf(c, x + o, y - 10, 46, 17, 0.5 + r() * 2.1, GREENS[i % 5], "rgba(35,80,40,0.4)"); }
  for (let i = 0; i < 26; i++) { const x = 20 + r() * 984, y = 40 + r() * 300; for (let k = 0; k < 5; k++) leaf(c, x, y, 13, 6, k * 1.257, i % 2 ? "#ff7fb0" : "#ffd65a"); c.fillStyle = "#fff6d8"; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }
}, 32));
export const mossTex = () => canvasTex(512, 512, (c, r) => {
  for (let i = 0; i < 20; i++) {
    const x = r() * 512, y = r() * 512, w = 24 + r() * 48;
    tiled(c, 512, x, y, w * 2, (p, q) => { for (let k = 0; k < 9; k++) { const a = k * 0.7, d = k ? w * 0.62 : 0; c.fillStyle = "#6fa94c"; c.beginPath(); c.arc(p + Math.cos(a) * d, q + Math.sin(a) * d * 0.8, w * (0.42 + (k % 3) * 0.08), 0, 7); c.fill(); } });
    tiled(c, 512, x, y, w * 2, (p, q) => { for (let k = 0; k < 4; k++) { c.fillStyle = "#8fc55c"; c.beginPath(); c.arc(p + Math.cos(k * 1.9) * w * 0.4, q + Math.sin(k * 1.9) * w * 0.3, w * 0.2, 0, 7); c.fill(); } });
  }
}, 33);
/** Stepped fret, a purely geometric band. */
export const fretTex = () => canvasTex(256, 128, (c) => {
  c.strokeStyle = "#5f7f72"; c.lineWidth = 11; c.lineJoin = "miter";
  c.beginPath(); c.moveTo(0, 8); c.lineTo(256, 8); c.moveTo(0, 120); c.lineTo(256, 120); c.stroke();
  for (const x of [0, 128]) { c.beginPath(); c.moveTo(x + 6, 100); c.lineTo(x + 6, 30); c.lineTo(x + 104, 30); c.lineTo(x + 104, 98); c.lineTo(x + 44, 98); c.lineTo(x + 44, 62); c.lineTo(x + 74, 62); c.stroke(); }
}, 34);

/** Paint on the grass, seen from above: paths, stream banks, paving, shade. */
export const PATHS: readonly (readonly [number, number])[][] = [
  [[0, 13], [0, 24], [2, 35], [0, 46]], [[2, 35], [-8, 45], [-12, 53]], [[13, 0], [25, 4], [34, 0], [44, -1], [52, 2]], [[21, 7], [25, 4]],
  [[0, -24], [8, -29], [17, -30], [20, -32]], [[17, -30], [12, -38], [6, -46]], [[-22, 1], [-20, -10], [-20, -26]], [[-33, -26], [-40, -30], [-45, -31]], [[-31.5, -39], [-26, -45], [-28, -52]],
  [[-45, -13], [-46, -22], [-42, -30]], [[-52, -44], [-54, -30], [-50, -18], [-45, -13]], [[39, -28], [49, -28], [52, -40], [44, -52], [30, -53]],
];
export const groundTex = (map: GameMap) => canvasTex(2048, 2048, (c, r) => {
  const k = 2048 / (map.half * 2), X = (x: number) => (x + map.half) * k;
  c.lineCap = c.lineJoin = "round";
  const twin = (f: (s: number) => void) => { f(1); f(-1); };
  const line = (pts: readonly (readonly [number, number])[], w: number, col: string, dx = 0) => twin((s) => {
    c.strokeStyle = col; c.lineWidth = w * k; c.beginPath(); c.moveTo(X(s * pts[0][0] + dx), X(s * pts[0][1] + dx));
    for (let i = 1; i < pts.length - 1; i++) c.quadraticCurveTo(X(s * pts[i][0] + dx), X(s * pts[i][1] + dx), X((s * (pts[i][0] + pts[i + 1][0])) / 2 + dx), X((s * (pts[i][1] + pts[i + 1][1])) / 2 + dx));
    const e = pts[pts.length - 1]; c.lineTo(X(s * e[0] + dx), X(s * e[1] + dx)); c.stroke();
  });
  const blob = (x: number, z: number, w: number, col: string) => { c.fillStyle = col; for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(X(x + Math.cos(i * 1.05 + x) * w * 0.55), X(z + Math.sin(i * 1.05 + x) * w * 0.55), w * 0.6 * k, 0, 7); c.fill(); } };
  for (let i = 0; i < 90; i++) blob((r() - 0.5) * 112, (r() - 0.5) * 112, 1.5 + r() * 3.5, i % 2 ? "rgba(48,118,62,0.24)" : "rgba(176,214,92,0.2)");
  const bank = STREAM.filter((_, i) => i % 2 === 0).map((p) => [p.x, p.z] as const);
  line(bank, STREAM_R * 2 + 2.6, "#4d9447"); line(bank, STREAM_R * 2 + 1.7, "#d3bd83"); line(bank, STREAM_R * 2 + 0.7, "#a98f5f");
  for (const p of PATHS) line(p, 3.5, "#4f9546");
  for (const p of PATHS) line(p, 3.0, "#c79a62");
  for (const p of PATHS) line(p, 1.9, "#d8b078", 0.12);
  for (const p of map.pieces) if (p.s === "cyl" && p.mat === "mud") { blob(p.pos.x, p.pos.z, p.r * 1.35, "#a87c4c"); }
  // Paving around the temple, thinning out with distance
  for (let x = -19; x <= 19; x++) for (let z = -19; z <= 19; z++) {
    const d = Math.max(Math.abs(x), Math.abs(z)); if (d >= 12 && r() < (d - 12) / 6.5) continue;
    const s = 0.94 * k, a = X(x * 1.02), b = X(z * 1.02); c.fillStyle = "#8f8a6c"; c.beginPath(); c.roundRect(a - s / 2, b - s / 2, s, s, 4); c.fill();
    c.fillStyle = pick(r, ["#cfc7a2", "#c2ba95", "#d9d2ae"]); c.beginPath(); c.roundRect(a - s / 2 + 1, b - s / 2 + 1, s - 3, s - 3, 4); c.fill();
  }
  for (let i = 0; i < 1500; i++) leaf(c, r() * 2048, r() * 2048, 6 + r() * 5, 2.6, r() * 6.3, pick(r, ["#e0b24c", "#c9793e", "#b8d868", "#3f873f", "#9bd45f"]));
}, 35, false) as THREE.CanvasTexture;
