// Toon look: ramp lighting, procedural textures, and inverted-hull outlines.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng } from "../../shared/weapons";

export const INK = "#1b2440";

let ramp: THREE.DataTexture | null = null;
/** Three soft-edged light bands. x = 0..1 maps to N.L = -1..1. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const n = 256, d = new Uint8Array(n);
  const step = (e: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e) / 0.035 + 0.5)); return t * t * (3 - 2 * t); };
  for (let i = 0; i < n; i++) {
    const ndl = (i / (n - 1)) * 2 - 1;
    d[i] = 255 * (0.62 * step(0.03, ndl) + 0.38 * step(0.42, ndl));
  }
  ramp = new THREE.DataTexture(d, n, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  return ramp;
}

export const toon = (p: THREE.MeshToonMaterialParameters = {}) => new THREE.MeshToonMaterial({ gradientMap: toonRamp(), ...p });

/**
 * Back faces pushed out along (smoothed) normals. Width grows with distance so the line keeps
 * roughly the same thickness on screen.
 */
export function outlineMaterial(color: THREE.ColorRepresentation = INK, px = 1, fog = true): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, fog });
  m.onBeforeCompile = (s) => {
    s.uniforms.uPx = { value: px };
    s.vertexShader = "uniform float uPx;\n" + s.vertexShader.replace("#include <begin_vertex>", `
      vec4 olV = vec4(position, 1.0);
      #ifdef USE_INSTANCING
        olV = instanceMatrix * olV;
      #endif
      float olD = -(modelViewMatrix * olV).z;
      vec3 transformed = position + normal * clamp(olD * 0.0021, 0.004, 0.075) * uPx;`);
  };
  m.customProgramCacheKey = () => "outline";
  return m;
}

/** Copy of a geometry whose normals are averaged over coincident corners, so the hull has no gaps. */
export function hullOf(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src;
  const p = g.getAttribute("position"), n = g.getAttribute("normal");
  const acc = new Map<string, { s: THREE.Vector3; seen: THREE.Vector3[] }>();
  const key = (i: number) => `${Math.round(p.getX(i) * 2000)},${Math.round(p.getY(i) * 2000)},${Math.round(p.getZ(i) * 2000)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i), v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i));
    let a = acc.get(k);
    if (!a) acc.set(k, (a = { s: new THREE.Vector3(), seen: [] }));
    if (!a.seen.some((o) => o.dot(v) > 0.98)) { a.seen.push(v); a.s.add(v); }
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) acc.get(key(i))!.s.clone().normalize().toArray(out, i * 3);
  const r = new THREE.BufferGeometry();
  r.setAttribute("position", new THREE.BufferAttribute(new Float32Array(p.array as Float32Array), 3));
  r.setAttribute("normal", new THREE.BufferAttribute(out, 3));
  return r;
}

/** Non-indexed copy with one flat vertex colour and no uv, ready for merging. */
export function tinted(src: THREE.BufferGeometry, color: THREE.ColorRepresentation, keepUv = false): THREE.BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  if (!keepUv) g.deleteAttribute("uv");
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k);
  const c = new THREE.Color(color), a = new Float32Array(g.getAttribute("position").count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g;
}

export function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(gs, false);
  if (!g) throw new Error("incompatible geometries");
  for (const x of gs) x.dispose();
  return g;
}

/** Collects coloured primitives into one mesh plus one outline hull. */
export class ModelBuilder {
  private parts: THREE.BufferGeometry[] = [];
  private hulls: THREE.BufferGeometry[] = [];
  private glows: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, outline = true): this {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    this.parts.push(tinted(g, color));
    if (outline) this.hulls.push(hullOf(g));
    return this;
  }
  /** Unlit, always bright part. */
  glow(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    this.glows.push(tinted(g, color));
    this.hulls.push(hullOf(g));
    return this;
  }
  build(): BuiltModel {
    return { solid: merge(this.parts), hull: this.hulls.length ? merge(this.hulls) : null, glow: this.glows.length ? merge(this.glows) : null };
  }
}
export interface BuiltModel { solid: THREE.BufferGeometry; hull: THREE.BufferGeometry | null; glow: THREE.BufferGeometry | null }

export function modelGroup(m: BuiltModel, solid: THREE.Material, hull: THREE.Material, glow: THREE.Material, shadow = true): THREE.Group {
  const g = new THREE.Group(), a = new THREE.Mesh(m.solid, solid);
  a.castShadow = shadow; a.receiveShadow = shadow;
  g.add(a);
  if (m.hull) g.add(new THREE.Mesh(m.hull, hull));
  if (m.glow) g.add(new THREE.Mesh(m.glow, glow));
  return g;
}

// ---- procedural textures ----

export function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D, r: () => number) => void, seed = 1, repeat = true): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  draw(cv.getContext("2d")!, rng(seed));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
/** Draws the same thing at every wrap-around offset so that the texture tiles. */
export function tiled(c: CanvasRenderingContext2D, s: number, x: number, y: number, r: number, f: (x: number, y: number) => void) {
  for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s])
    if (x + ox + r > 0 && x + ox - r < s && y + oy + r > 0 && y + oy - r < s) f(x + ox, y + oy);
}

export const snowTex = () => canvasTex(1024, 1024, (c, r) => {
  c.fillStyle = "#eff6ff"; c.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 30; i++) {
    const x = r() * 1024, y = r() * 1024, w = 60 + r() * 130, h = 10 + r() * 22, a = 0.15 + r() * 0.25;
    c.fillStyle = i % 3 ? "rgba(206,224,248,0.5)" : "rgba(255,255,255,0.9)";
    tiled(c, 1024, x, y, w, (p, q) => { c.beginPath(); c.ellipse(p, q, w, h, a, 0, 7); c.fill(); });
  }
  c.strokeStyle = "rgba(160,190,232,0.55)"; c.lineWidth = 3.5; c.lineCap = "round";
  for (let i = 0; i < 34; i++) {
    const x = r() * 1024, y = r() * 1024, l = 16 + r() * 34;
    tiled(c, 1024, x, y, 60, (a, b) => { c.beginPath(); c.moveTo(a, b); c.quadraticCurveTo(a + l / 2, b - 10, a + l, b); c.stroke(); });
  }
  c.fillStyle = "rgba(255,255,255,0.95)";
  for (let i = 0; i < 90; i++) { c.beginPath(); c.arc(4 + r() * 1016, 4 + r() * 1016, 1.5 + r() * 2.5, 0, 7); c.fill(); }
}, 11);

export const stoneTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#c3cbe2"; c.fillRect(0, 0, 512, 512);
  const rows = 4, rh = 128;
  for (let y = 0; y < rows; y++) {
    const off = y % 2 ? 128 : 0;
    for (let x = 0; x < 2; x++) {
      const px = x * 256 + off, l = 205 + r() * 32;
      for (const o of [0, -512]) {
        c.fillStyle = `rgb(${l - 12},${l - 4},${l + 14})`;
        c.beginPath(); c.roundRect(px + o + 5, y * rh + 5, 246, rh - 10, 12); c.fill();
        c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(px + o + 14, y * rh + 9, 226, 6);
        c.fillStyle = "rgba(70,86,140,0.14)"; c.fillRect(px + o + 10, y * rh + rh - 24, 236, 16);
      }
    }
  }
  c.strokeStyle = "rgba(80,95,145,0.45)"; c.lineWidth = 3; c.lineCap = "round";
  for (let i = 0; i < 9; i++) {
    const x = 20 + r() * 460, y = 20 + r() * 460;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + 10 + r() * 14, y + 8 + r() * 10); c.lineTo(x + 14 + r() * 22, y + 4 + r() * 6); c.stroke();
  }
}, 5);

export const woodTex = () => canvasTex(512, 512, (c, r) => {
  for (let i = 0; i < 4; i++) {
    const y = i * 128, k = 0.93 + r() * 0.1;
    c.fillStyle = `rgb(${236 * k},${170 * k},${104 * k})`; c.fillRect(0, y, 512, 128);
    c.fillStyle = "rgba(255,225,170,0.45)"; c.fillRect(0, y + 5, 512, 6);
    c.strokeStyle = "rgba(150,86,44,0.4)"; c.lineWidth = 4; c.lineCap = "round";
    for (let j = 0; j < 5; j++) {
      const x = r() * 400, yy = y + 26 + r() * 80, l = 50 + r() * 100;
      c.beginPath(); c.moveTo(x, yy); c.bezierCurveTo(x + l * 0.3, yy - 7, x + l * 0.6, yy + 7, x + l, yy); c.stroke();
    }
    c.fillStyle = "#7a452a"; c.fillRect(0, y + 122, 512, 6);
    const jx = (i * 190 + 60) % 512; c.fillRect(jx, y, 6, 128);
    for (const dx of [-16, 24]) for (const dy of [30, 98]) { c.beginPath(); c.arc(jx + dx, y + dy, 5, 0, 7); c.fill(); }
  }
}, 7);

export const iceTex = () => canvasTex(512, 512, (c, r) => {
  c.fillStyle = "#a9e6fb"; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14; i++) {
    const x = r() * 512, y = r() * 512, w = 30 + r() * 80;
    c.fillStyle = i % 2 ? "rgba(214,247,255,0.55)" : "rgba(110,196,236,0.35)";
    tiled(c, 512, x, y, w * 1.5, (a, b) => { c.beginPath(); c.moveTo(a - w, b); c.lineTo(a + w * 0.2, b - w * 0.5); c.lineTo(a + w, b + w * 0.1); c.lineTo(a - w * 0.1, b + w * 0.6); c.fill(); });
  }
  c.strokeStyle = "rgba(255,255,255,0.9)"; c.lineWidth = 3; c.lineCap = "round";
  for (let i = 0; i < 13; i++) {
    const x = r() * 512, y = r() * 512, a0 = 0.7 + r() * 0.5, l = 40 + r() * 80;
    tiled(c, 512, x, y, 130, (a, b) => { c.beginPath(); c.moveTo(a, b); c.lineTo(a + Math.cos(a0) * l, b - Math.sin(a0) * l); c.stroke(); });
  }
}, 9);

/** Body of a snowman: faint tint plus strokes that make the rolling visible. */
export const bodyTex = (base: string, mark: string, cracks: boolean, seed: number) => canvasTex(512, 256, (c, r) => {
  c.fillStyle = base; c.fillRect(0, 0, 512, 256);
  c.strokeStyle = mark; c.fillStyle = mark; c.lineCap = "round"; c.lineJoin = "round";
  if (cracks) {
    c.lineWidth = 4;
    for (let i = 0; i < 9; i++) {
      let x = r() * 512, y = 40 + r() * 176, a = r() * 6.28;
      c.beginPath(); c.moveTo(x, y);
      for (let j = 0; j < 5; j++) { a += (r() - 0.5) * 1.7; x += Math.cos(a) * 20; y += Math.sin(a) * 15; c.lineTo(x, y); }
      c.stroke();
    }
  } else {
    c.globalAlpha = 0.6; c.lineWidth = 6;
    for (let i = 0; i < 16; i++) {
      const x = ((i + r() * 0.6) / 16) * 512, y = 45 + r() * 166, s = 7 + r() * 9;
      if (i % 3 === 0) { c.beginPath(); c.ellipse(x, y, s, s * 0.7, 0, 0, 7); c.fill(); }
      else { c.beginPath(); c.arc(x, y, s * 1.5, 3.5 + r(), 5.6 + r()); c.stroke(); }
    }
  }
}, seed);
