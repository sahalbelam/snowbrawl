// Lost Jungle: humid green-gold daylight, giant trees, moss and vines, drifting leaves. Plants and stone only.
import * as THREE from "three";
import type { GameMap, Piece } from "../../../shared/map";
import { ROCKS, STREAM } from "../../../shared/maps/jungle";
import { rng } from "../../../shared/weapons";
import { INK, ModelBuilder, hullOf, merge, outlineMaterial, tinted, toon } from "../toon";
import { RAPIER, STATIC_ONLY } from "../../../shared/world";
import type { Theme, ThemeCtx, ThemeScene } from "../theme";
import { PATHS, barkTex, bedTex, crownTex, dripTex, fretTex, grassTex, groundTex, ivyTex, mossStoneTex, mossTex, mudTex, plankTex, thatchTex } from "./jungle-tex";

const SUN = new THREE.Vector3(-0.42, 0.8, 0.43).normalize();
const HAZE = "#dcefc9", FOG = { near: 38, far: 235 };
type Uni = { value: number };
type Rnd = () => number;
const UP = new THREE.Vector3(0, 1, 0), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), COL = new THREE.Color();

/** Wind: bends instanced plants by their local height. `amp` in local units at height 1. */
function sway<T extends THREE.Material>(m: T, t: Uni, amp: number, key: string): T {
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.uniforms.uWind = t;
    s.vertexShader = "uniform float uWind;\n" + s.vertexShader.replace("#include <project_vertex>", `
      #ifdef USE_INSTANCING
        float wP = uWind * 1.3 + instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
        transformed.xz += vec2(sin(wP), cos(wP * 0.83 + transformed.x * 2.0)) * ${amp.toFixed(4)} * transformed.y;
      #endif
      #include <project_vertex>`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** Leaf blades as flat strips, seen from both sides and always lit from above (see `bothSides`). */
class Blades {
  private p: number[] = []; private c: number[] = [];
  /** Arching strip: starts at (x,y,z), goes out along `a`, rises to `h`, tip at `len`. */
  add(x: number, y: number, z: number, a: number, len: number, h: number, w: number, base: string, tip: string, segs = 3, droop = 1): this {
    const cb = new THREE.Color(base), ct = new THREE.Color(tip), dx = Math.cos(a), dz = Math.sin(a), pts: [number, number, number, number][] = [];
    for (let i = 0; i <= segs; i++) { const t = i / segs; pts.push([x + dx * len * t, y + h * Math.sin(t * Math.PI * (0.5 + 0.32 * droop)), z + dz * len * t, i === segs ? 0 : w * Math.sin(Math.PI * (0.18 + 0.72 * t))]); }
    const v = (i: number, s: number) => [pts[i][0] - dz * pts[i][3] * s, pts[i][1], pts[i][2] + dx * pts[i][3] * s];
    for (let i = 0; i < segs; i++) {
      const quad = i === segs - 1 ? [[v(i, -1), v(i, 1), v(i + 1, 0)]] : [[v(i, -1), v(i, 1), v(i + 1, 1)], [v(i, -1), v(i + 1, 1), v(i + 1, -1)]];
      for (const tri of quad) for (const q of tri) {
        this.p.push(q[0], q[1], q[2]); COL.copy(cb).lerp(ct, Math.min(1, Math.hypot(q[0] - x, q[2] - z) / Math.max(0.01, len) * 0.7 + (q[1] - y) / Math.max(0.01, h) * 0.3)); this.c.push(COL.r, COL.g, COL.b);
      }
    }
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), n = new Float32Array(this.p.length); for (let i = 1; i < n.length; i += 3) n[i] = 1;
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("normal", new THREE.BufferAttribute(n, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    return g;
  }
}

/** Puffy crown from squashed spheres: dark underneath, sunlit on top. */
function crown(blobs: number[][], detail: number, lo: string, hi: string): { solid: THREE.BufferGeometry; hull: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [], hulls: THREE.BufferGeometry[] = [], a = new THREE.Color(lo), b = new THREE.Color(hi);
  let y0 = Infinity, y1 = -Infinity; for (const o of blobs) { y0 = Math.min(y0, o[1] - o[3] * 0.62); y1 = Math.max(y1, o[1] + o[3] * 0.62); }
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, detail), p = g.getAttribute("position"), uv = g.getAttribute("uv");
    for (let i = 0; i < p.count; i++) { // same bump for coincident corners
      const X = p.getX(i), Y = p.getY(i), Z = p.getZ(i), k = 1 + 0.07 * Math.sin(X * 3.1 + x) * Math.sin(Z * 2.7 + y) + 0.05 * Math.sin(Y * 4.3);
      p.setXYZ(i, X * k + x, Y * k * 0.62 + y, Z * k + z); uv.setXY(i, uv.getX(i) * 4, uv.getY(i) * 2);
    }
    const t = tinted(g, "#fff", true), c = t.getAttribute("color"), tp = t.getAttribute("position");
    for (let i = 0; i < c.count; i++) { const f = (tp.getY(i) - y0) / (y1 - y0); COL.copy(a).lerp(b, Math.min(1, Math.max(0, f * 1.25 - 0.1))); c.setXYZ(i, COL.r, COL.g, COL.b); }
    parts.push(t); hulls.push(hullOf(g)); g.dispose();
  }
  return { solid: merge(parts), hull: merge(hulls) };
}

/** Double-sided without flipping the normal, so the back of a leaf is as bright as the front. */
function bothSides<T extends THREE.Material>(m: T): T {
  m.side = THREE.DoubleSide;
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { before.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_begin>", "float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;"); };
  return m;
}

function instances(ctx: ThemeCtx, root: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4[], cast: boolean, tint?: (i: number) => THREE.ColorRepresentation): THREE.InstancedMesh {
  const im = ctx.own(new THREE.InstancedMesh(g, m, at.length));
  at.forEach((x, i) => { im.setMatrixAt(i, x); if (tint) im.setColorAt(i, COL.set(tint(i))); });
  im.castShadow = cast; im.receiveShadow = !(m instanceof THREE.MeshBasicMaterial); im.frustumCulled = false; im.matrixAutoUpdate = false;
  root.add(im);
  return im;
}
const place = (x: number, y: number, z: number, yaw: number, s: number, sy = s) => new THREE.Matrix4().compose(P.set(x, y, z), Q.setFromAxisAngle(UP, yaw), S.set(s, sy, s));

// ---------------------------------------------------------------- sky and far away
const SKY_VS = "varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }";
function buildSky(ctx: ThemeCtx, t: Uni): THREE.Mesh {
  const m = ctx.own(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uSun: { value: SUN }, uH: { value: new THREE.Color(HAZE) }, uTime: t }, vertexShader: SKY_VS,
    fragmentShader: `uniform vec3 uSun, uH; uniform float uTime; varying vec3 vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return noise(p)*0.55 + noise(p*2.1+3.7)*0.28 + noise(p*4.3+9.1)*0.17; }
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
        vec3 c = mix(uH, vec3(0.36,0.72,0.78), smoothstep(0.0, 0.5, h)); c = mix(c, vec3(0.10,0.45,0.66), smoothstep(0.4, 1.0, h));
        float n = fbm(d.xz / (h + 0.25) * 1.2 + uTime * 0.005), k = smoothstep(0.05, 0.22, h);
        c = mix(c, vec3(0.93,0.97,0.84), smoothstep(0.55, 0.57, n) * k * 0.7); c = mix(c, vec3(1.0,1.0,0.93), smoothstep(0.62, 0.64, n) * k * 0.9);
        c += vec3(1.0,0.82,0.42) * (pow(s, 7.0) * 0.16 + pow(s, 60.0) * 0.4); c = mix(c, vec3(1.0,0.98,0.84), smoothstep(0.9980, 0.9985, s));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  const s = new THREE.Mesh(ctx.own(new THREE.SphereGeometry(400, 40, 24)), m);
  s.frustumCulled = false; s.renderOrder = -10;
  return s;
}

function buildFar(ctx: ThemeCtx): THREE.Group {
  const root = new THREE.Group(), p: number[] = [], c: number[] = [], haze = new THREE.Color(HAZE);
  // Rings of hills with a bumpy canopy line, paler with distance
  for (const [R, H, col, mist] of [[330, 78, "#5d9c86", 0.62], [250, 50, "#4f9468", 0.42], [175, 27, "#3f8a50", 0.2]] as const) {
    const N = 300, a = new THREE.Color(col).lerp(haze, mist), b = a.clone().lerp(haze, 0.55), hgt: number[] = [];
    for (let i = 0; i < N; i++) { const t = (i / N) * Math.PI * 2; hgt.push(H * (0.5 + 0.28 * Math.sin(t * 3 + R) + 0.2 * Math.sin(t * 7 + R * 2) + 0.08 * Math.abs(Math.sin(t * 41)) + 0.07 * Math.abs(Math.sin(t * 97 + 1)))); }
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, t0 = (i / N) * Math.PI * 2, t1 = ((i + 1) / N) * Math.PI * 2, x0 = Math.cos(t0) * R, z0 = Math.sin(t0) * R, x1 = Math.cos(t1) * R, z1 = Math.sin(t1) * R;
      for (const [x, y, z, k] of [[x0, -6, z0, b], [x1, -6, z1, b], [x1, hgt[j], z1, a], [x0, -6, z0, b], [x1, hgt[j], z1, a], [x0, hgt[i], z0, a]] as [number, number, number, THREE.Color][]) { p.push(x, y, z); c.push(k.r, k.g, k.b); }
    }
  }
  const g = ctx.own(new THREE.BufferGeometry()), m = ctx.own(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  root.add(new THREE.Mesh(g, m));
  // Stepped temples far away
  const tb: THREE.BufferGeometry[] = [];
  for (const [a, R, s] of [[0.5, 205, 1], [2.35, 235, 1.25], [4.1, 200, 0.9]]) for (let i = 0; i < 6; i++) {
    const w = (46 - i * 7) * s;
    tb.push(tinted(new THREE.BoxGeometry(w, 9 * s, w).rotateY(0.6 - a).translate(Math.cos(a) * R, (4 + i * 9) * s, Math.sin(a) * R), new THREE.Color(i % 2 ? "#9fb693" : "#8fa888").lerp(haze, 0.45)));
  }
  root.add(new THREE.Mesh(ctx.own(merge(tb)), m));
  const ring = new THREE.Mesh(ctx.own(new THREE.RingGeometry(ctx.map.half + 3, 335, 64, 1).rotateX(-Math.PI / 2).translate(0, -0.1, 0)), ctx.own(new THREE.MeshBasicMaterial({ color: "#6aab55" })));
  root.add(ring);
  return root;
}

// ---------------------------------------------------------------- water
const WATER_VS = "varying vec2 vUv; varying float vD; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }";
const waterMat = (t: Uni, fall: boolean) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: fall ? THREE.DoubleSide : THREE.FrontSide, uniforms: { uTime: t, uFog: { value: new THREE.Color(HAZE) } }, vertexShader: WATER_VS,
  fragmentShader: `uniform float uTime; uniform vec3 uFog; varying vec2 vUv; varying float vD;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
    void main(){
      float e = min(vUv.x, 1.0 - vUv.x);
      ${fall ? `
      float n = noise(vec2(vUv.x * 11.0, vUv.y * 0.55 + uTime * 2.6)), k = smoothstep(0.52, 0.56, n);
      vec3 c = mix(vec3(0.36,0.78,0.84), vec3(0.93,1.0,0.98), k); float a = 0.93;
      if (e < 0.02 + 0.05 * noise(vec2(vUv.y * 1.5 + uTime * 3.0, 3.0))) discard;` : `
      vec2 q = vec2(vUv.x * 5.0, vUv.y * 0.55 - uTime * 0.55);
      float n = noise(q * 1.3 + noise(q * 2.0) * 0.8), w = smoothstep(0.03, 0.0, abs(n - 0.52)) * 0.75;
      float f = step(e, 0.035 + 0.035 * noise(vec2(vUv.y * 1.4 - uTime * 0.4, 7.0)));
      vec3 c = mix(vec3(0.20,0.62,0.66), vec3(0.42,0.83,0.80), smoothstep(0.3, 0.75, noise(q * 0.7 + 4.0)));
      c = mix(c, vec3(0.94,1.0,0.96), max(w, f)); float a = mix(0.72, 0.95, max(w, f));`}
      c = mix(c, uFog, smoothstep(${FOG.near.toFixed(1)}, ${FOG.far.toFixed(1)}, vD)); gl_FragColor = vec4(c, a);
      #include <colorspace_fragment>
    }`,
});
function streamSurface(): THREE.BufferGeometry {
  const p: number[] = [], uv: number[] = [], ix: number[] = [], across = [[-3.35, 0.02, 0], [-2.9, 0.11, 0.07], [2.9, 0.11, 0.93], [3.35, 0.02, 1]];
  for (const s of [1, -1]) {
    let d = 0;
    STREAM.forEach((q, i) => {
      const a = STREAM[Math.max(0, i - 1)], b = STREAM[Math.min(STREAM.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z), nx = -(b.z - a.z) / l, nz = (b.x - a.x) / l;
      if (i) d += Math.hypot(q.x - STREAM[i - 1].x, q.z - STREAM[i - 1].z);
      const o = p.length / 3;
      for (const [w, y, u] of across) { p.push(s * (q.x + nx * w), y, s * (q.z + nz * w)); uv.push(u, d); }
      if (i) for (let k = 0; k < 3; k++) ix.push(o + k - 4, o + k, o + k - 3, o + k - 3, o + k, o + k + 1);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals();
  if (g.getAttribute("normal").getY(1) < 0) { for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.setIndex(ix); }
  return g;
}

// ---------------------------------------------------------------- growth on the solid pieces
const topOf = (p: Piece) => (p.s === "box" ? p.pos.y + p.half.y : 0);
const covered = (p: Piece & { s: "box" }, map: GameMap) => map.pieces.some((q) => q !== p && q.s === "box" && q.mat !== "clip" && Math.abs(q.pos.y - q.half.y - topOf(p)) < 0.06 && Math.abs(q.pos.x - p.pos.x) < q.half.x && Math.abs(q.pos.z - p.pos.z) < q.half.z);

function buildGrowth(ctx: ThemeCtx, r: Rnd): THREE.Group {
  const root = new THREE.Group(), { map, own } = ctx, H = map.half;
  const add = (gs: THREE.BufferGeometry[], tex: THREE.Texture, color = "#ffffff") => {
    const m = new THREE.Mesh(own(merge(gs)), own(toon({ map: own(tex), alphaTest: 0.45, color, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    m.receiveShadow = true; m.matrixAutoUpdate = false; root.add(m);
  };
  const drips: THREE.BufferGeometry[] = [], moss: THREE.BufferGeometry[] = [], ivy: THREE.BufferGeometry[] = [], fret: THREE.BufferGeometry[] = [];
  const plane = (w: number, h: number, metres: number, off: number) => { const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), u = g.getAttribute("uv"); for (let i = 0; i < u.count; i++) u.setX(i, u.getX(i) * w / metres + off); return g; };
  for (const p of map.pieces) {
    if (p.s !== "box" || (p.mat !== "stone" && p.mat !== "leaves") || p.half.y < 0.15) continue;
    if (Math.max(p.half.x, p.half.z) > H) continue; // arena wall: ivy below
    const c = covered(p, map);
    if (!c && p.mat === "stone") {
      const g = new THREE.PlaneGeometry(p.half.x * 2, p.half.z * 2).rotateX(-Math.PI / 2).toNonIndexed(), u = g.getAttribute("uv"), o = r();
      for (let i = 0; i < u.count; i++) u.setXY(i, (u.getX(i) * p.half.x * 2) / 7 + o, (u.getY(i) * p.half.z * 2) / 7 + o);
      moss.push(g.rotateY(p.yaw).translate(p.pos.x, topOf(p) + 0.012, p.pos.z));
    }
    if (c && p.half.x < 12) continue;
    if (topOf(p) < 0.9) continue;
    for (const [w, d, a] of [[p.half.x, p.half.z, 0], [p.half.z, p.half.x, Math.PI / 2], [p.half.x, p.half.z, Math.PI], [p.half.z, p.half.x, -Math.PI / 2]]) {
      const slab = p.half.y < 0.3, h = slab ? (p.half.x > 12 ? 0.75 : 0.6) : Math.min(1.5, p.half.y * 1.3);
      drips.push(plane(w * 2 + 0.05, h, 5, r()).translate(0, p.half.y - h / 2 + 0.02, d + 0.025).rotateY(a + p.yaw).translate(p.pos.x, p.pos.y, p.pos.z));
    }
  }
  for (const a of [0, 1, 2, 3]) {
    ivy.push(plane(H * 2, 4.9, 9.8, a * 0.3).translate(0, 2.5, -H + 0.035).rotateY(a * Math.PI / 2));
    // Stone bands on the temple, left and right of the entrances and around the upper tier
    for (const s of [1, -1]) fret.push(plane(9.6, 0.7, 1.4, 0).translate(s * 6.95, 2.1, 12.02).rotateY(a * Math.PI / 2));
    fret.push(plane(13.4, 0.8, 1.6, 0).translate(0, 5.1, 7.02).rotateY(a * Math.PI / 2));
  }
  add(drips, dripTex()); add(moss, mossTex()); add(ivy, ivyTex()); add(fret, fretTex());
  // Paint on the grass
  const paint = new THREE.Mesh(own(new THREE.PlaneGeometry(H * 2, H * 2).rotateX(-Math.PI / 2).translate(0, 0.012, 0)), own(toon({ map: own(groundTex(map)), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  paint.receiveShadow = true; paint.renderOrder = -1; root.add(paint);
  // Round bark over the fallen trunks, facets over the boulders
  const bark: THREE.BufferGeometry[] = [], barkHull: THREE.BufferGeometry[] = [], rock: THREE.BufferGeometry[] = [], rockHull: THREE.BufferGeometry[] = [];
  const grey = new THREE.Color("#b9b194"), green = new THREE.Color("#86b356");
  for (const p of map.pieces) {
    if (p.s === "box" && p.mat === "bark") {
      const l = p.half.z * 2 + 0.3, g = new THREE.CylinderGeometry(0.72, 0.76, l, 16, 1).rotateX(Math.PI / 2).rotateY(p.yaw).translate(p.pos.x, 0.52, p.pos.z), n = g.toNonIndexed(), u = n.getAttribute("uv");
      for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 2, u.getY(i) * 2); barkHull.push(hullOf(g)); bark.push(tinted(n, "#e8dcc8", true)); g.dispose();
    }
  }
  for (const [rx, rz, rr, rh] of ROCKS) for (const s of [1, -1]) {
      // Polygon just outside the drum, pushed out a little at half height, so what you hit is what you see
      const n0 = 9, o = new THREE.CylinderGeometry(1, 1.03, rh + 0.03, n0, 2).translate(0, (rh + 0.03) / 2, 0), q = o.getAttribute("position"), R = rr / Math.cos(Math.PI / n0) + 0.01;
      for (let i = 0; i < q.count; i++) { const y = q.getY(i), a = Math.atan2(q.getZ(i), q.getX(i)), mid = Math.abs(y - rh / 2) < 0.1, k = R * (1 + (mid ? 0.05 + 0.05 * Math.sin(Math.round((a * n0) / 6.2832) * 2.4 + rx) : 0)); q.setX(i, q.getX(i) * k); q.setZ(i, q.getZ(i) * k); }
      o.rotateY(rx * s).translate(rx * s, 0, rz * s); rockHull.push(hullOf(o));
      const g = o.toNonIndexed(); o.dispose(); g.computeVertexNormals();
      const t = tinted(g, "#fff"), c = t.getAttribute("color"), n = t.getAttribute("normal");
      for (let i = 0; i < c.count; i++) { COL.copy(n.getY(i) > 0.62 ? green : grey).multiplyScalar(0.94 + 0.1 * Math.abs(n.getX(i))); c.setXYZ(i, COL.r, COL.g, COL.b); }
      rock.push(t); g.dispose();
  }
  const ink = own(outlineMaterial(INK, 0.9)), solid = (g: THREE.BufferGeometry[], m: THREE.Material) => { const o = new THREE.Mesh(own(merge(g)), m); o.castShadow = o.receiveShadow = true; root.add(o); };
  solid(bark, own(toon({ map: own(barkTex()), vertexColors: true }))); solid(rock, own(toon({ vertexColors: true })));
  root.add(new THREE.Mesh(own(merge([...barkHull, ...rockHull])), ink));
  root.traverse((o) => { o.matrixAutoUpdate = false; });
  return root;
}

// ---------------------------------------------------------------- trees and undergrowth
const BLOBS = [[0, 1.9, 0, 3.6], [3.3, 0.5, 0.7, 2.7], [-3.1, 0.6, 1.2, 2.8], [0.6, 0.35, 3.4, 2.6], [-0.7, 0.45, -3.3, 2.7], [2.2, 1.3, -2.3, 2.3], [-2.4, 1.5, -1.6, 2.2]];

function buildPlants(ctx: ThemeCtx, r: Rnd, wind: Uni): THREE.Group {
  const root = new THREE.Group(), { map, own, sim } = ctx, H = map.half;
  const leafy = own(sway(toon({ map: own(crownTex()), vertexColors: true }), wind, 0.012, "j-crown")), leafInk = own(sway(outlineMaterial("#1d3a33", 1), wind, 0.012, "j-crown-ink"));
  const ink = own(outlineMaterial(INK, 0.8)), plain = own(toon({ vertexColors: true })), barkM = own(toon({ map: own(barkTex()), vertexColors: true }));
  const trunks = map.pieces.filter((p): p is Piece & { s: "cyl" } => p.s === "cyl" && p.mat === "bark");

  // Crowns above the trunks inside; the lowest leaves hang well above eye level even on the temple
  const near = crown(BLOBS.slice(0, 6), 2, "#2f7d49", "#a5d65a"); own(near.solid); own(near.hull);
  const cm = trunks.map((t) => { const s = 1.0 + (t.r - 1) * 0.55; return place(t.pos.x, 13.4, t.pos.z, t.pos.x * 1.7, s * (0.95 + r() * 0.15), s); });
  instances(ctx, root, near.solid, leafy, cm, false, (i) => ["#ffffff", "#f1ffd8", "#e2f7e6"][i % 3]); instances(ctx, root, near.hull, leafInk, cm, false);
  const shade = own(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })), sg = crown(BLOBS.slice(0, 6), 1, "#fff", "#fff"); sg.hull.dispose(); // coarse stand-in that only casts the shadow
  instances(ctx, root, own(sg.solid), shade, cm, true);
  // Roots
  const rb = new ModelBuilder();
  for (let i = 0; i < 6; i++) { const g = new THREE.ConeGeometry(0.34, 1.5, 5, 1, true).rotateZ(0.95).translate(-0.98, 0.12, 0); rb.add(g, i % 2 ? "#9a6b42" : "#8a5d39", 0, 0, 0, 0, i * 1.047, 0); }
  const roots = rb.build(); own(roots.solid); own(roots.hull!);
  const rm = trunks.map((t) => place(t.pos.x, 0, t.pos.z, t.pos.z, t.r, 0.8));
  instances(ctx, root, roots.solid, plain, rm, false); instances(ctx, root, roots.hull!, ink, rm, false);

  // Giants beyond the wall, in rows of growing height
  const far = crown(BLOBS.slice(0, 6), 1, "#2b7448", "#93cc58"); own(far.solid); own(far.hull);
  const tg = own(tinted(new THREE.CylinderGeometry(0.42, 0.62, 1, 9).translate(0, 0.5, 0), "#ffffff", true)), fm: THREE.Matrix4[] = [], ft: THREE.Matrix4[] = [];
  let rows0 = 0; // only the first row gets an outline
  for (let row = 0; row < 3; row++) {
    const n = [36, 32, 26][row]; if (row === 1) rows0 = fm.length;
    for (let i = 0; i < n; i++) {
      const u = ((i + r() * 0.6) / n) * 4, side = Math.floor(u), f = (u - side) * 2 - 1, D = H + 6 + row * 10 + r() * 4, a = (side * Math.PI) / 2, lx = f * D, lz = -D;
      const x = lx * Math.cos(a) + lz * Math.sin(a), z = -lx * Math.sin(a) + lz * Math.cos(a), h = 9 + row * 6 + r() * 5, s = 1.15 + row * 0.25 + r() * 0.35;
      if (Math.abs(Math.abs(x) - 14) < 7 && Math.abs(z) > H && x * z > 0) continue; // room for the waterfalls
      fm.push(place(x, h, z, r() * 6, s, s * 1.15)); ft.push(place(x, -0.2, z, r() * 6, 1.6 + row * 0.4, h + 1));
    }
  }
  instances(ctx, root, far.solid, leafy, fm, false, (i) => ["#ffffff", "#dff5e4", "#f4ffd2", "#d3ecd8"][i % 4]); instances(ctx, root, far.hull, leafInk, fm.slice(0, rows0), false);
  instances(ctx, root, tg, barkM, ft, false);

  // Big-leaf plants on top of the wall and behind it
  const bl = new Blades(); for (let i = 0; i < 8; i++) bl.add(0, 0, 0, i * 0.7 + (i % 2) * 0.2, 1.3 + (i % 3) * 0.3, 1.1 + (i % 2) * 0.5, 0.3, "#2f7f46", i % 2 ? "#8fce57" : "#6dba4f", 5);
  const blades = own(bothSides(sway(toon({ vertexColors: true }), wind, 0.05, "j-blade"))), big = own(bl.build()), bm: THREE.Matrix4[] = [];
  for (let i = 0; i < 160; i++) { const f = (r() * 2 - 1) * H, a = (i % 4) * Math.PI / 2, D = H + 0.55; bm.push(place(f * Math.cos(a) - D * Math.sin(a), 4.95, -f * Math.sin(a) - D * Math.cos(a), r() * 6, 0.8 + r() * 0.8)); }
  instances(ctx, root, big, blades, bm, false);

  // Undergrowth: only on bare ground, all of it below half a metre
  const ray = new RAPIER.Ray({ x: 0, y: 3, z: 0 }, { x: 0, y: -1, z: 0 });
  const bare = (x: number, z: number, y = 0) => { ray.origin.x = x; ray.origin.z = z; ray.origin.y = y + 3; const h = sim.world.castRay(ray, 4, true, undefined, STATIC_ONLY); return h !== null && Math.abs(3 - h.timeOfImpact) < 0.02; };
  const onPath = (x: number, z: number) => PATHS.some((p) => p.some((b, i) => i > 0 && [1, -1].some((s) => { const a = p[i - 1], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((s * x - a[0]) * dx + (s * z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(s * x - a[0] - dx * t, s * z - a[1] - dz * t) < 1.9; }))) || Math.max(Math.abs(x), Math.abs(z)) < 14;
  const spots = (n: number, s0: number, s1: number, cluster: number): THREE.Matrix4[] => {
    const o: THREE.Matrix4[] = [];
    for (let k = 0; k < n * 6 && o.length < n; ) {
      const cx = (r() * 2 - 1) * (H - 1), cz = (r() * 2 - 1) * (H - 1);
      for (let j = 0; j < cluster; j++, k++) {
        const x = cx + (r() - 0.5) * cluster * 0.5, z = cz + (r() - 0.5) * cluster * 0.5;
        if (Math.max(Math.abs(x), Math.abs(z)) > H - 0.5 || onPath(x, z) || !bare(x, z) || map.pads.some((p) => Math.hypot(p.pos.x - x, p.pos.z - z) < 1.6)) continue;
        o.push(place(x, 0, z, r() * 6.3, s0 + r() * (s1 - s0)));
      }
    }
    return o;
  };
  const tuft = new Blades(); for (let i = 0; i < 6; i++) tuft.add((i % 3) * 0.05, 0, (i % 2) * 0.05, i * 1.1, 0.16 + (i % 3) * 0.05, 0.3 + (i % 2) * 0.1, 0.03, "#3f8f43", i % 2 ? "#a7dc62" : "#86c956", 2, 0);
  instances(ctx, root, own(tuft.build()), blades, spots(1700, 0.7, 1.15, 7), false);
  const fern = new Blades(); for (let i = 0; i < 9; i++) fern.add(0, 0, 0, i * 0.7, 0.62 + (i % 3) * 0.1, 0.36, 0.085, "#2f7d45", i % 2 ? "#7cc653" : "#5fae4a", 4);
  instances(ctx, root, own(fern.build()), blades, spots(430, 0.75, 1.2, 3), false);
  const flower = new Blades(); for (let i = 0; i < 3; i++) flower.add(0, 0, 0, i * 2.1, 0.12, 0.2, 0.04, "#3f8f43", "#7cc653", 2).add(-0.01, 0, 0, i * 2.1, 0.02, 0.32, 0.014, "#3f8f43", "#5fae4a", 2, 0);
  const petals = new Blades(), fs = spots(260, 0.9, 1.3, 4); for (let i = 0; i < 5; i++) petals.add(0, 0.3, 0, i * 1.257, 0.13, 0.05, 0.055, "#fff3c4", "#ffffff", 2);
  instances(ctx, root, own(flower.build()), blades, fs, false); instances(ctx, root, own(petals.build()), blades, fs, false, (i) => ["#ff8fbd", "#ffd454", "#ffffff", "#c9a2ff"][(i >> 2) % 4]);

  // Glowing mushrooms: in the temple, at the foot of trees and rocks
  const mb = new ModelBuilder(), glow = own(new THREE.MeshBasicMaterial({ vertexColors: true }));
  for (const [x, z, h, s] of [[0, 0, 0.3, 0.15], [0.2, 0.1, 0.2, 0.11], [-0.12, 0.18, 0.15, 0.08]]) mb.add(new THREE.CylinderGeometry(s * 0.28, s * 0.36, h, 5, 1, true), "#eaf7dc", x, h / 2, z).glow(new THREE.SphereGeometry(s, 8, 3, 0, 6.2832, 0, 1.6), "#5ff0d2", x, h - 0.02, z);
  const mush = mb.build(), mm: THREE.Matrix4[] = []; own(mush.solid); own(mush.hull!); own(mush.glow!);
  for (const sx of [1, -1]) for (const sz of [1, -1]) for (const [x, z] of [[4.1, 4.1], [3.2, 4.2], [1.55, 5.4], [1.55, 8.6], [1.5, 11.2], [5.6, 1.55], [9.4, 1.5]]) mm.push(place(sx * x, 0, sz * z, r() * 6, 0.9 + r() * 0.5));
  for (const t of trunks) for (let i = 0; i < 2; i++) { const a = r() * 6.3, x = t.pos.x + Math.cos(a) * (t.r + 0.35), z = t.pos.z + Math.sin(a) * (t.r + 0.35); if (bare(x, z)) mm.push(place(x, 0, z, a, 0.7 + r() * 0.5)); }
  instances(ctx, root, mush.solid, plain, mm, false); instances(ctx, root, mush.hull!, ink, mm, false); instances(ctx, root, mush.glow!, glow, mm, false);
  return root;
}

/** Cliffs outside the wall where the streams come from. */
function buildFalls(ctx: ThemeCtx, fall: THREE.Material): THREE.Group {
  const root = new THREE.Group(), { own } = ctx, b = new ModelBuilder(), H = ctx.map.half, sheets: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    const x = -14 * s, z = (d: number) => -(H + d) * s;
    for (const [dx, h, d, w, c] of [[-6.5, 21, 9, 7, "#a49c80"], [6.5, 19, 9.5, 7, "#b0a88b"], [0, 17, 13, 9, "#978f74"], [-12, 12, 10, 6, "#b0a88b"], [12, 11, 10, 6, "#a49c80"], [-4.6, 8, 6.5, 3.6, "#b9b194"], [4.8, 6.5, 6, 3.4, "#a49c80"]] as const) {
      b.add(new THREE.CylinderGeometry(w * 0.52, w * 0.66, h, 7, 1), c, x + dx, h / 2 - 1, z(d), 0, dx, 0); b.add(new THREE.CylinderGeometry(w * 0.56, w * 0.5, 0.9, 7), "#79b04f", x + dx, h - 0.8, z(d), 0, dx, 0);
    }
    sheets.push(new THREE.PlaneGeometry(6.4, 17).translate(0, 8, 0).rotateY(s > 0 ? 0 : Math.PI).translate(x, 0, z(6.2)), new THREE.PlaneGeometry(5.2, 5.1).rotateY(s > 0 ? 0 : Math.PI).translate(x, 2.55, z(-0.09)));
  }
  for (const g of sheets) { const u = g.getAttribute("uv"), p = g.getAttribute("position"); for (let i = 0; i < u.count; i++) u.setY(i, p.getY(i)); }
  const m = b.build(); root.add(new THREE.Mesh(own(m.solid), own(toon({ vertexColors: true }))), new THREE.Mesh(own(m.hull!), own(outlineMaterial(INK, 0.9))));
  const f = new THREE.Mesh(own(merge(sheets)), fall); f.renderOrder = 1; root.add(f);
  return root;
}

/** Slanted sunbeams between the crowns. Faint, so that they never hide anyone. */
function buildShafts(ctx: ThemeCtx, r: Rnd, t: Uni): THREE.InstancedMesh {
  const a = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), g = ctx.own(merge([a.clone().toNonIndexed(), a.clone().rotateY(Math.PI / 2).toNonIndexed()])), at: THREE.Matrix4[] = [];
  a.dispose();
  const m = ctx.own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: t },
    vertexShader: "varying vec2 vUv; varying float vF; uniform float uTime; void main(){ vUv = uv; vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.0); vF = smoothstep(3.0, 10.0, -mv.z) * (0.75 + 0.25 * sin(uTime * 0.5 + instanceMatrix[3].x)); gl_Position = projectionMatrix * mv; }",
    fragmentShader: "varying vec2 vUv; varying float vF; void main(){ float e = 1.0 - abs(vUv.x * 2.0 - 1.0); gl_FragColor = vec4(vec3(1.0,0.9,0.55), 0.13 * vF * smoothstep(0.0,0.6,e) * smoothstep(0.0,0.25,vUv.y) * smoothstep(1.0,0.55,vUv.y)); }",
  }));
  Q.setFromUnitVectors(UP, SUN); const q = Q.clone();
  for (const [x, z] of [[17, -14], [26, -6], [12, -30], [30, 9], [37, -20], [8, 18], [26, 34], [47, 30], [40, -40], [4, -42], [50, -14], [19, 40]]) for (const s of [1, -1]) { const w = 1.4 + r() * 2; at.push(new THREE.Matrix4().compose(P.set(x * s, 0, z * s), q, S.set(w, 17, w))); }
  const o = instances(ctx, new THREE.Group(), g, m, at, false); o.receiveShadow = false; o.renderOrder = 4;
  return o;
}

function build(ctx: ThemeCtx): ThemeScene {
  const root = new THREE.Group(), r = rng(1234), time: Uni = { value: 0 }, { own } = ctx;
  const sky = buildSky(ctx, time), river = new THREE.Mesh(own(streamSurface()), own(waterMat(time, false)));
  river.renderOrder = 1;
  root.add(sky, buildFar(ctx), buildGrowth(ctx, r), buildPlants(ctx, r, time), river, buildFalls(ctx, own(waterMat(time, true))), buildShafts(ctx, r, time));

  // Pollen and drifting leaves around the camera, none of it indoors
  const N = 2600, pos = new Float32Array(N * 3), rnd = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = r() * 40; pos[i * 3 + 1] = r() * 20; pos[i * 3 + 2] = r() * 40; rnd[i] = r(); }
  const g = own(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aR", new THREE.BufferAttribute(rnd, 1));
  const u = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 800 }, uRoof: { value: ctx.roof() }, uHalf: { value: ctx.map.half } };
  const dust = new THREE.Points(g, own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute float aR; uniform float uTime, uScale, uHalf; uniform vec3 uCam; uniform sampler2D uRoof; varying float vA, vL, vS, vC;
      void main(){
        vL = step(0.86, aR); vC = fract(aR * 37.0); vS = uTime * (1.0 + vC * 2.0) + aR * 60.0;
        vec3 box = vec3(40.0, 20.0, 40.0), p = position + vec3(sin(uTime*0.5+aR*40.0)*mix(0.8,1.6,vL) + uTime*0.35, -uTime*mix(0.12,0.9,vL) + sin(uTime*0.4+aR*90.0)*0.4, cos(uTime*0.45+aR*70.0)*1.1);
        p = uCam + mod(p - uCam, box) - box*0.5;
        vec4 mv = viewMatrix * vec4(p,1.0); float d = -mv.z;
        vA = smoothstep(0.8,2.5,d) * (1.0 - smoothstep(12.0,19.0,length(p-uCam)));
        if (p.y < 0.03 || (max(abs(p.x), abs(p.z)) < uHalf && p.y < texture2D(uRoof, p.xz / (2.0*uHalf) + 0.5).r && p.y < 12.0)) vA = 0.0;
        gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * mix(0.02 + 0.015*vC, 0.12 + 0.05*vC, vL) / d, 1.0, 40.0);
      }`,
    fragmentShader: `varying float vA, vL, vS, vC;
      void main(){
        if (vA < 0.01) discard; vec2 q = gl_PointCoord - 0.5;
        if (vL > 0.5) { q = mat2(cos(vS),-sin(vS),sin(vS),cos(vS)) * q; q.y *= 2.1 + 1.6 * sin(vS * 1.7); if (abs(q.y) > 0.5 * (0.25 - q.x*q.x) * 3.0) discard;
          gl_FragColor = vec4(vC < 0.4 ? vec3(0.42,0.68,0.16) : vC < 0.75 ? vec3(0.85,0.62,0.12) : vec3(0.75,0.30,0.10), vA); }
        else { float l = length(q); if (l > 0.5) discard; gl_FragColor = vec4(1.0,0.93,0.6, vA * 0.75 * smoothstep(0.5,0.1,l)); }
        #include <colorspace_fragment>
      }`,
  })));
  dust.frustumCulled = false; dust.renderOrder = 5; root.add(dust);
  return {
    root,
    quality(q) { g.setDrawRange(0, q === "low" ? 600 : q === "medium" ? 1500 : N); },
    update(_dt, t, cam, scale) { sky.position.copy(cam); time.value = t % 3600; u.uTime.value = t % 1000; u.uCam.value.copy(cam); u.uScale.value = scale; },
  };
}

export const jungleTheme: Theme = {
  light: { dir: SUN, color: "#fff0c4", intensity: 2.15, sky: "#eef7dc", ground: "#a4bf96", hemi: 1.5 },
  fog: { color: HAZE, ...FOG }, foot: "#8fa07e", dust: "#b98d5a", snowCaps: false, gun: { sun: 2.0, hemi: 1.55 },
  surfaces: {
    grass: { tex: grassTex, metres: 9 }, stone: { tex: mossStoneTex, metres: 4 }, wood: { tex: plankTex, metres: 3 }, bark: { tex: barkTex, metres: 4 },
    leaves: { tex: thatchTex, metres: 3 }, water: { tex: bedTex, metres: 4 }, mud: { tex: mudTex, metres: 4 }, metal: { tex: null, metres: 2, color: "#8fa0d0" },
  },
  build,
};
