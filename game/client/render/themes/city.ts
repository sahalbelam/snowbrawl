// Neon District: a rainy cartoon night. Real light is only the moon, the sky and a handful of point
// lights; every lamp, sign and window is unlit geometry plus additive glow painted on the surfaces.
import * as THREE from "three";
import { cityCars, cityDoors, cityFacades, cityLamps, citySigns, cityTubes, cityUpCars } from "../../../shared/maps/city";
import { rng } from "../../../shared/weapons";
import type { Theme, ThemeCtx, ThemeScene } from "../theme";
import { INK, ModelBuilder, merge, modelGroup, outlineMaterial, tinted, toon } from "../toon";
import { asphaltTex, brickTex, concreteTex, dirtTex, glassTex, glowTex, metalTex, pavingTex, plankTex, signAtlas, skylineTex, waterTex } from "./city-tex";

const MOON = new THREE.Vector3(-0.46, 0.76, 0.46).normalize();
const FOG = "#39417f";
const H = Math.PI / 2, V = THREE.Vector3;

/** Collects unlit additive quads (light pools, reflections, halos on walls) into one mesh. */
class Glow {
  private p: number[] = []; private u: number[] = []; private c: number[] = []; private col = new THREE.Color();
  // raised ground, so that a pool of light lies on the pavement as well as on the road
  private static readonly RAISED: [number, number, number, number, number][] = [[-12.8, 12.8, -12.8, 12.8, 0.18], ...([
    [5, 28, 5, 28], [5, 28, 33, 52], [33, 52, 33, 52], [33, 52, 5, 6.8], [5, 28, -28, -5], [5, 28, -52, -33]] as const)
    .flatMap(([a, b, c, d]): [number, number, number, number, number][] => [[a, b, c, d, 0.12], [-b, -a, -d, -c, 0.12]]),
    [33, 52, -28, -5.5, 0.1], [-52, -33, 5.5, 28, 0.1]];
  quad(o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, color: string, k: number, u0 = 0, v0 = 0, u1 = 1, v1 = 1) {
    this.col.set(color).multiplyScalar(k);
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
      this.p.push(o.x + a.x * s + b.x * t, o.y + a.y * s + b.y * t, o.z + a.z * s + b.z * t); this.u.push(u0 + (u1 - u0) * s, v0 + (v1 - v0) * t); this.c.push(this.col.r, this.col.g, this.col.b);
    }
  }
  private flat(x0: number, x1: number, z0: number, z1: number, y: number, full: [number, number, number, number], color: string, k: number) {
    const [a, b, c, d] = full, u = (x: number) => (x - a) / (b - a), w = (z: number) => (d - z) / (d - c);
    this.quad(new V(x0, y, z1), new V(x1 - x0, 0, 0), new V(0, 0, z0 - z1), color, k, u(x0), w(z1), u(x1), w(z0));
  }
  /** Spot on the ground; follows kerbs. */
  ground(x: number, z: number, rx: number, rz: number, color: string, k: number) {
    const f: [number, number, number, number] = [x - rx, x + rx, z - rz, z + rz];
    this.flat(...f, 0.03, f, color, k);
    for (const [a, b, c, d, y] of Glow.RAISED) { const x0 = Math.max(a, f[0]), x1 = Math.min(b, f[1]), z0 = Math.max(c, f[2]), z1 = Math.min(d, f[3]); if (x1 > x0 && z1 > z0) this.flat(x0, x1, z0, z1, y + 0.03, f, color, k); }
  }
  // footprints of everything with a ceiling: light of a tube stays inside its building
  private static readonly ROOMS: [number, number, number, number][] = ([[13.3, 26.7, 13.3, 26.7], [13.3, 26.7, -26.7, -13.3], [34, 52, 7, 27], [8, 26.6, 36, 50], [34, 52, -27, -7], [17.8, 26.7, -49.7, -36.3], [5.8, 13.2, -49.7, -36.3]] as const)
    .flatMap(([a, b, c, d]): [number, number, number, number][] => [[a, b, c, d], [-b, -a, -d, -c]]);
  level(x: number, y: number, z: number, rx: number, rz: number, color: string, k: number) {
    const f: [number, number, number, number] = [x - rx, x + rx, z - rz, z + rz], q = Glow.ROOMS.find(([a, b, c, d]) => x > a && x < b && z > c && z < d) ?? f;
    this.flat(Math.max(f[0], q[0]), Math.min(f[1], q[1]), Math.max(f[2], q[2]), Math.min(f[3], q[3]), y, f, color, k);
  }
  /** Spot on a wall whose outward normal has this yaw. */
  wall(x: number, y: number, z: number, yaw: number, rw: number, rh: number, color: string, k: number) {
    const cx = Math.cos(yaw), cz = -Math.sin(yaw);
    this.quad(new V(x - cx * rw + Math.sin(yaw) * 0.04, y - rh, z - cz * rw + Math.cos(yaw) * 0.04), new V(cx * rw * 2, 0, cz * rw * 2), new V(0, rh * 2, 0), color, k);
  }
  build(ctx: ThemeCtx, tex: THREE.Texture): THREE.Mesh {
    const g = ctx.own(new THREE.BufferGeometry());
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    const m = new THREE.Mesh(g, ctx.own(new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
    m.renderOrder = 2;
    return m;
  }
}

function buildSky(ctx: ThemeCtx): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
  const m = ctx.own(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uMoon: { value: new V(-0.62, 0.36, -0.7).normalize() }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: `
      uniform vec3 uMoon; uniform float uTime; varying vec3 vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return noise(p)*0.55 + noise(p*2.1+3.7)*0.28 + noise(p*4.3+9.1)*0.17; }
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 c = mix(vec3(0.16,0.10,0.36), vec3(0.036,0.05,0.22), smoothstep(0.0, 0.4, h));
        c = mix(c, vec3(0.012,0.018,0.10), smoothstep(0.35, 1.0, h));
        c += vec3(0.32,0.08,0.26) * pow(1.0-h, 9.0) * 0.55;
        vec2 g = vec2(atan(d.z, d.x) * 26.0, asin(clamp(d.y,-1.0,1.0)) * 30.0), id = floor(g), f = fract(g) - 0.5;
        float r = hash(id); vec2 o = vec2(hash(id+3.1), hash(id+7.7)) * 0.6 - 0.3;
        float st = smoothstep(0.075*r, 0.03*r, length(f-o)) * step(0.72, r) * smoothstep(0.08,0.3,h) * (0.7+0.3*sin(uTime*(1.0+r*2.0)+r*50.0));
        float s = dot(d, uMoon); float disc = smoothstep(0.9938, 0.9942, s);
        c += st * vec3(0.8,0.9,1.0) * (1.0-disc);
        c += vec3(0.35,0.42,0.85) * (pow(max(s,0.0), 90.0)*0.5 + pow(max(s,0.0), 12.0)*0.16);
        vec3 side = normalize(uMoon + vec3(0.036,0.028,-0.016)); 
        vec3 moon = mix(vec3(0.62,0.70,0.93), vec3(0.98,0.97,0.88), smoothstep(0.9925,0.9932, dot(d, side)));
        c = mix(c, moon, disc);
        vec2 q = d.xz / (h + 0.25) * 1.3 + uTime * 0.005; float n = fbm(q), k = smoothstep(0.02, 0.2, h);
        c = mix(c, vec3(0.075,0.08,0.26), smoothstep(0.55, 0.57, n) * k * 0.6 * (1.0-disc*0.75));
        c = mix(c, vec3(0.115,0.12,0.34), smoothstep(0.62, 0.64, n) * k * 0.65 * (1.0-disc*0.75));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(ctx.own(new THREE.SphereGeometry(400, 48, 32)), m);
  mesh.frustumCulled = false; mesh.renderOrder = 1; // last of the opaque things: only visible sky costs anything
  return mesh;
}

/** Towers outside the walls, nearest row first; haze comes from the fog. */
function buildSkyline(ctx: ThemeCtx, neon: THREE.BufferGeometry[]): THREE.Group {
  const root = new THREE.Group(), r = rng(5), half = ctx.map.half, sets: THREE.BufferGeometry[][] = [[], []], tints = ["#a3a9ea", "#c49be6", "#8fc0ee", "#b3b0f2", "#dfa3cf"], cols = ["#ff4fb4", "#53e7ff", "#ffb13d", "#b06bff"];
  const tower = (x: number, z: number, w: number, d: number, h: number, row: number) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(), uv = g.getAttribute("uv"), n = g.getAttribute("normal"), ou = Math.floor(r() * 8) / 8, ov = Math.floor(r() * 16) / 16;
    const t = tinted(g, tints[Math.floor(r() * tints.length)], true), c = t.getAttribute("color"), tu = t.getAttribute("uv"), k = 0.62 + row * 0.16;
    for (let i = 0; i < uv.count; i++) {
      const side = Math.abs(n.getX(i)) > 0.5 ? d : w, roof = Math.abs(n.getY(i)) > 0.5, s = roof ? 0.5 : Math.abs(n.getX(i)) > 0.5 ? 0.72 : 1;
      tu.setXY(i, roof ? 0.01 : uv.getX(i) * (Math.max(1, Math.round(side / 2.6)) / 8) + ou, roof ? 0.01 : uv.getY(i) * (Math.round(h / 3) / 16) + ov);
      c.setXYZ(i, c.getX(i) * s * k, c.getY(i) * s * k, c.getZ(i) * s * k);
    }
    sets[r() < 0.5 ? 0 : 1].push(t.translate(x, h / 2 - 0.5, z)); g.dispose();
    if (r() < 0.4) neon.push(tinted(new THREE.BoxGeometry(w + 0.5, 0.45, d + 0.5).translate(x, h - 1.3 - r() * 3, z), cols[Math.floor(r() * 4)]));
    if (r() < 0.35) neon.push(tinted(new THREE.BoxGeometry(0.5, 0.5, 0.5).translate(x, h + 3.2, z), "#ff4a4a"), tinted(new THREE.BoxGeometry(0.16, 3.4, 0.16).translate(x, h + 1.2, z), "#4a5296"));
  };
  for (const [ax, sx] of [[0, 1], [0, -1], [1, 1], [1, -1]]) for (let a = -half - 12; a < half + 12; ) { // right behind the walls: the street goes on
    const w = 9 + r() * 7, h = 13 + r() * 20, d = 9 + r() * 5, p = half + 2.6 + d / 2; if (ax) tower(sx * p, a + w / 2, d, w - 0.8, h, 0); else tower(a + w / 2, sx * p, w - 0.8, d, h, 0); a += w;
  }
  for (const [n, R, h0, row] of [[34, 100, 26, 1], [40, 150, 44, 2]] as const) for (let i = 0; i < n; i++) { const a = ((i + r() * 0.6) / n) * Math.PI * 2, q = R + r() * 24; tower(Math.cos(a) * q, Math.sin(a) * q, 12 + r() * 9, 12 + r() * 9, h0 * (0.7 + r() * 0.9), row); }
  sets.forEach((s, i) => { const t = ctx.own(skylineTex(31 + i)); t.magFilter = THREE.LinearFilter; root.add(new THREE.Mesh(ctx.own(merge(s)), ctx.own(new THREE.MeshBasicMaterial({ map: t, vertexColors: true })))); });
  root.add(new THREE.Mesh(ctx.own(new THREE.RingGeometry(half + 4, 330, 48, 1).rotateX(-H).translate(0, -0.4, 0)), ctx.own(new THREE.MeshBasicMaterial({ color: "#232a5c" }))));
  return root;
}

/** Windows, air conditioners and posts of light on every outside wall. */
function buildFacades(ctx: ThemeCtx, glow: Glow): THREE.Group {
  const root = new THREE.Group(), r = rng(8), at: { m: THREE.Matrix4; c: string }[] = [], ac: THREE.Matrix4[] = [], q = new THREE.Quaternion(), up = new V(0, 1, 0), one = new V(1, 1, 1);
  const lit = ["#ffd98a", "#ffc36b", "#ffe9b0", "#8fe3ff", "#ff9fdc"], mat = (x: number, y: number, z: number, yaw: number, s = one) => new THREE.Matrix4().compose(new V(x, y, z), q.setFromAxisAngle(up, yaw), s);
  for (const f of cityFacades) {
    const tx = Math.cos(f.yaw), tz = -Math.sin(f.yaw), nx = Math.sin(f.yaw), nz = Math.cos(f.yaw), tower = f.style === "tower";
    if (f.w < 1.75) continue;
    const cols = tower ? Math.floor((f.w - 0.8) / 2) : Math.max(1, Math.floor(f.w / 3.2)), rows = tower ? Math.floor((f.y1 - f.y0 - 0.6) / 2.75) : 1;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const o = (i - (cols - 1) / 2) * (f.w / cols) * (tower ? 0.94 : 1), y = tower ? f.y0 + 1.7 + j * 2.75 : f.y0 + 1.72, x = f.x + tx * o, z = f.z + tz * o;
      if (citySigns.some((s) => Math.abs(s.x - x) < 0.8 + (Math.abs(tx) * s.w) / 2 && Math.abs(s.z - z) < 0.8 + (Math.abs(tz) * s.w) / 2 && Math.abs(s.y - y) < 0.9 + s.h / 2)) continue; // behind a sign
      const on = r() < (tower ? 0.46 : 0.7), c = on ? lit[Math.floor(r() * (r() < 0.75 ? 3 : 5))] : r() < 0.5 ? "#33407f" : "#3f4f98";
      at.push({ m: mat(x + nx * 0.01, y, z + nz * 0.01, f.yaw), c });
      if (on && !tower) glow.wall(x, y, z, f.yaw, 1.5, 1.7, c, 0.2);
      if ((tower ? j > 1 && r() < 0.1 : f.y0 > 1 && r() < 0.6)) ac.push(mat(x + tx * 0.95 + nx * 0.2, y - 0.55, z + tz * 0.95 + nz * 0.2, f.yaw));
    }
  }
  const b = new ModelBuilder(), fr = "#dfe4ff", bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  b.add(bx(1.36, 0.12, 0.12), fr, 0, 0.72, 0.03).add(bx(1.5, 0.12, 0.24), fr, 0, -0.76, 0.08).add(bx(0.12, 1.4, 0.12), fr, -0.62, 0, 0.03).add(bx(0.12, 1.4, 0.12), fr, 0.62, 0, 0.03).add(bx(0.07, 1.4, 0.07), fr, 0, 0, 0.03).add(bx(1.2, 0.07, 0.07), fr, 0, 0.18, 0.03);
  const frame = b.build(), pane = ctx.own(new THREE.PlaneGeometry(1.2, 1.4)), sm = ctx.own(toon({ vertexColors: true }));
  frame.hull?.dispose();
  const A = ctx.own(new THREE.InstancedMesh(ctx.own(frame.solid), sm, at.length)), B = ctx.own(new THREE.InstancedMesh(pane, ctx.own(new THREE.MeshBasicMaterial()), at.length)), col = new THREE.Color();
  at.forEach((o, i) => { A.setMatrixAt(i, o.m); B.setMatrixAt(i, o.m); B.setColorAt(i, col.set(o.c)); });
  const u = new ModelBuilder().add(bx(0.8, 0.56, 0.4), "#c9d2f0").add(bx(0.66, 0.42, 0.02), "#56629f", 0, 0, 0.205, 0, 0, 0, false).build();
  const C = ctx.own(new THREE.InstancedMesh(ctx.own(u.solid), sm, ac.length)), D = ctx.own(new THREE.InstancedMesh(ctx.own(u.hull!), ctx.own(outlineMaterial(INK, 0.8)), ac.length));
  ac.forEach((m, i) => { C.setMatrixAt(i, m); D.setMatrixAt(i, m); });
  for (const m of [A, B, C, D]) { m.frustumCulled = false; root.add(m); }
  C.receiveShadow = A.receiveShadow = true;
  return root;
}

/** Lane markings, crossings, bay lines: flat paint that takes shadows. */
function buildPaint(ctx: ThemeCtx): THREE.Mesh {
  const g: THREE.BufferGeometry[] = [], quad = (x: number, z: number, w: number, d: number, c: string, y = 0.012) => { for (const s of [1, -1]) g.push(tinted(new THREE.PlaneGeometry(w, d).rotateX(-H).translate(x * s, y, z * s), c)); };
  const W = "#cfd8ff", Y = "#ffd166";
  for (let a = 18.4; a < 54; a += 4) { quad(a, 0, 2, 0.16, Y); quad(0, a, 0.16, 2, Y); }
  for (let i = -4; i <= 4; i++) { quad(14.6, i * 1.05, 2.6, 0.52, W); quad(i * 1.05, 14.6, 0.52, 2.6, W); quad(30.5, i * 1.05, 2.2, 0.52, W); quad(i * 1.05, 30.5, 0.52, 2.2, W); }
  quad(34, 4.7, 36, 0.12, W); quad(34, -4.7, 36, 0.12, W); quad(4.7, 34, 0.12, 36, W); quad(-4.7, 34, 0.12, 36, W);
  for (const x of [35, 38.6, 42.2]) { quad(x, 11, 0.12, 4.6, W); }
  for (const z of [16, 19.2, 22.4, 25.6]) quad(37.4, z, 4.8, 0.12, W);
  for (const x of [35.6, 38.6, 41.6]) quad(x, 24.2, 0.12, 4.4, W, 3.412); for (const x of [46.6, 50.2]) quad(x, 10, 0.12, 4.6, W, 3.412);
  for (let i = 0; i < 9; i++) quad(53 + (i % 2) * 0.9, -48 + i * 11, 0.9, 0.9, i % 2 ? Y : "#ff9a5c");
  const m = new THREE.Mesh(ctx.own(merge(g)), ctx.own(toon({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
  m.receiveShadow = true;
  return m;
}

/** Everything small and solid-looking that does not collide: car parts, lamp heads, cables, planters. */
function buildDetails(ctx: ThemeCtx, neon: THREE.BufferGeometry[], glow: Glow, halos: number[]): THREE.Group {
  const b = new ModelBuilder(), bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d), col = new THREE.Color();
  const halo = (x: number, y: number, z: number, size: number, c: string, k: number, phase = 0) => { col.set(c).multiplyScalar(k); halos.push(x, y, z, size, col.r, col.g, col.b, phase); };
  const lightBox = (w: number, h: number, d: number, x: number, y: number, z: number, c: string, yaw = 0) => neon.push(tinted(bx(w, h, d).rotateY(yaw).translate(x, y, z), c));
  // lamps
  for (const l of cityLamps) {
    const dx = Math.sin(l.yaw), dz = Math.cos(l.yaw), top = l.y + 5.2, hx = l.x + dx * 1.3, hz = l.z + dz * 1.3;
    b.add(bx(0.14, 0.14, 1.5), "#4a558e", l.x + dx * 0.65, top, l.z + dz * 0.65, 0, l.yaw, 0).add(bx(0.44, 0.18, 0.8), "#3a447c", hx, top - 0.06, hz, 0, l.yaw, 0).add(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 10), "#4a558e", l.x, l.y + 0.25, l.z);
    lightBox(0.34, 0.06, 0.66, hx, top - 0.17, hz, l.color, l.yaw);
    halo(hx, top - 0.25, hz, 2.6, l.color, 0.55); glow.ground(hx, hz, 4.4, 4.4, l.color, 0.5); glow.ground(hx, hz, 1.1, 6.2, l.color, 0.16);
  }
  // vehicles
  const wheels = (x: number, y: number, z: number, yaw: number, w: number, l: number, R: number) => { const c = Math.cos(yaw), s = Math.sin(yaw); for (const a of [-1, 1]) for (const f of [-1, 1]) { const u = a * w, v = f * l; b.add(new THREE.CylinderGeometry(R, R, 0.26, 14).rotateZ(H), "#2b3262", x + u * c + v * s, y + R, z - u * s + v * c, 0, yaw, 0).add(new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.29, 8).rotateZ(H), "#c9d2f0", x + u * c + v * s, y + R, z - u * s + v * c, 0, yaw, 0, false); } };
  const ends = (x: number, y: number, z: number, yaw: number, w: number, l: number, on: boolean) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const a of [-1, 1]) for (const f of [1, -1]) { const u = a * w, v = f * (l + 0.01), px = x + u * c + v * s, pz = z - u * s + v * c; lightBox(0.4, 0.18, 0.06, px, y, pz, f > 0 ? "#fff1c4" : "#ff3d5a", yaw); if (on) halo(px + s * f * 0.1, y, pz + c * f * 0.1, 0.9, f > 0 ? "#ffe9b0" : "#ff3d5a", 0.4); }
    if (on) glow.ground(x + s * (l + 2.6), z + c * (l + 2.6), Math.abs(s) > 0.7 ? 3.2 : 1.8, Math.abs(s) > 0.7 ? 1.8 : 3.2, "#ffe9b0", 0.3);
  };
  cityCars.forEach((v, i) => {
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw), at = (u: number, w: number): [number, number] => [v.x + u * c + w * s, v.z - u * s + w * c];
    if (v.kind === "car") { wheels(v.x, 0, v.z, v.yaw, 0.88, 1.42, 0.34); ends(v.x, 0.62, v.z, v.yaw, 0.68, 2.25, i % 4 < 2); return; }
    const W = v.kind === "bus" ? 1.3 : 1.1, L = v.kind === "bus" ? 4.75 : 2.6, y = v.kind === "bus" ? 2.05 : 1.72, hh = v.kind === "bus" ? 0.85 : 0.62;
    wheels(v.x, 0, v.z, v.yaw, W - 0.1, L * 0.62, 0.42); ends(v.x, 0.62, v.z, v.yaw, W * 0.72, L, i % 4 < 2);
    const pane = (u: number, w: number, a: number, wd: number, cc: string) => { const [px, pz] = at(u, w); neon.push(tinted(bx(wd, hh, 0.04).rotateY(v.yaw + a).translate(px, y, pz), cc)); };
    pane(0, L + 0.015, 0, W * 1.7, "#6f8fe0"); pane(0, -L - 0.015, 0, W * 1.5, "#5570c4");
    for (const k of [-1, 1]) if (v.kind === "bus") for (let j = 0; j < 5; j++) pane(k * (W + 0.015), (j - 2) * 1.75, H, 1.45, (j + i) % 3 ? "#ffe0a0" : "#7fd8ff"); else pane(k * (W + 0.015), 1.5, H, 1.2, "#6f8fe0");
    const st = v.kind === "bus" ? "#ffffff" : "#ff7a9c"; for (const k of [-1, 1]) { const [px, pz] = at(k * (W + 0.01), 0); b.add(bx(0.03, 0.2, L * 1.98), st, px, 1.1, pz, 0, v.yaw, 0, false); }
  });
  for (const [x, y, z, yaw] of cityUpCars) for (const s of [1, -1]) { wheels(x * s, y, z * s, yaw + (s < 0 ? Math.PI : 0), 0.88, 1.42, 0.34); ends(x * s, y + 0.62, z * s, yaw + (s < 0 ? Math.PI : 0), 0.68, 2.25, false); }
  const T = (f: (s: number) => void) => { f(1); f(-1); };
  // fountain
  for (const [y, R, c] of [[2.3, 0.95, "#53e7ff"], [3.7, 1.25, "#ff4fb4"], [5.1, 0.95, "#b06bff"]] as const) neon.push(tinted(new THREE.TorusGeometry(R, 0.07, 8, 32).rotateX(H).translate(0, y, 0), c));
  neon.push(tinted(new THREE.OctahedronGeometry(0.9).scale(0.8, 1.35, 0.8).translate(0, 8.2, 0), "#c8f4ff"), tinted(new THREE.TorusGeometry(4.65, 0.07, 8, 56).rotateX(H).translate(0, 0.46, 0), "#53e7ff"));
  halo(0, 8.2, 0, 7, "#7fdcff", 0.5); halo(0, 3.7, 0, 6, "#ff6fd0", 0.28); glow.level(0, 0.5, 0, 6, 6, "#53c8ff", 0.4); glow.ground(0, 0, 11, 11, "#8f6bff", 0.28);
  // plants in tubs: low, nobody can hide behind them
  const bush = (x: number, y: number, z: number, along: "x" | "z", n: number, w: number) => T((s) => { for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * w; b.add(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.6, 1), i % 2 ? "#3fae8c" : "#57c793", (x + (along === "x" ? o : 0)) * s, y, (z + (along === "z" ? o : 0)) * s, 0, i, 0); } });
  for (const [x, z, a] of [[9.4, 3.6, "z"], [9.4, -3.6, "z"], [3.6, 9.4, "x"], [-3.6, 9.4, "x"]] as const) bush(x, 1.17, z, a, 4, 0.8);
  for (const [x, z, a] of [[5.9, 23, "z"], [5.9, 36.2, "z"], [5.9, -22, "z"], [23, 7.2, "x"], [23.4, -7.4, "x"]] as const) bush(x, 1.13, z, a, 3, 0.85);
  // neon along the eaves, with the light it throws on the wall
  const strip = (axis: "x" | "z", c: number, a: number, e: number, y: number, out: number, color: string) => T((s) => {
    const m = ((a + e) / 2) * s, l = e - a, k = c * s, o = out * s; if (axis === "x") lightBox(l, 0.09, 0.09, m, y, k + o * 0.05, color); else lightBox(0.09, 0.09, l, k + o * 0.05, y, m, color);
    glow.wall(axis === "x" ? m : k, y, axis === "x" ? k : m, axis === "x" ? (o > 0 ? 0 : Math.PI) : o * H, l * 0.62, 1.5, color, 0.3);
    if (y < 4) { if (axis === "x") glow.ground(m, k + o * 1.9, l * 0.6, 2.3, color, 0.3); else glow.ground(k + o * 1.9, m, 2.3, l * 0.6, color, 0.3); }
  });
  strip("x", 12.9, 13, 27, 6.7, -1, "#ff4fb4"); strip("z", 12.9, 13, 27, 6.7, -1, "#ff4fb4"); strip("z", 12.9, 13, 27, 3.3, -1, "#53e7ff"); strip("z", 27.1, 17, 27, 6.7, 1, "#ff4fb4"); strip("x", 27.1, 13, 27, 6.7, 1, "#b06bff");
  strip("x", -12.9, 13, 27, 6.7, 1, "#53e7ff"); strip("z", 12.9, -27, -13, 6.7, -1, "#53e7ff"); strip("z", 12.9, -27, -13, 3.3, -1, "#ffb13d"); strip("z", 27.1, -27, -13, 6.7, 1, "#53e7ff"); strip("x", -27.1, 13, 27, 6.7, -1, "#7dff8a");
  strip("x", -35.9, 5.4, 13.6, 3.3, 1, "#ff7a3d"); strip("x", -35.9, 17.4, 27.1, 3.3, 1, "#7dff8a"); strip("z", 27.1, -50, -36, 3.3, 1, "#7dff8a"); strip("z", 5.4, -50, -36, 3.3, -1, "#ff7a3d"); strip("x", -50.1, 5.4, 13.6, 3.3, -1, "#ff4fb4");
  strip("z", 8, 36, 50, 3.3, -1, "#ffb13d"); strip("x", 35.9, 8, 26.6, 3.3, -1, "#ffb13d"); strip("x", 50, 8, 26.6, 3.3, 1, "#ff4fb4"); strip("x", 6.9, 34, 52, 3.3, -1, "#53e7ff"); strip("z", 33.9, 7, 27, 3.3, -1, "#53e7ff"); strip("z", 52.1, 7, 27, 3.3, 1, "#b06bff"); strip("x", 27.1, 34, 52, 3.3, 1, "#53e7ff");
  strip("x", -6.9, 34, 52, 3.3, 1, "#ffe14d"); strip("x", -27.1, 34, 52, 3.3, -1, "#ff7a3d"); strip("z", 52.1, -27, -7, 3.3, 1, "#ffe14d"); strip("x", -16, 39.5, 52, 6.7, 1, "#ff7a3d");
  for (const [x, z, w, h, c] of [[44, 43.5, 11, 24, "#ff4fb4"], [46, -45, 9, 20, "#53e7ff"]] as const) T((s) => { for (const a of [-1, 1]) for (const e of [-1, 1]) lightBox(0.12, h - 1, 0.12, (x + (a * (w + 0.1)) / 2) * s, h / 2 + 0.6, (z + (e * (w + 0.1)) / 2) * s, c); lightBox(w + 0.3, 0.16, w + 0.3, x * s, h - 0.35, z * s, c); halo(x * s, h + 3.4, z * s, 2.4, "#ff4a4a", 0.7, 1.3); });
  // bridges: strip under each side
  for (const [x, z, l, axis, y, c] of [[18.42, 0, 25.6, "z", 6.64, "#ff4fb4"], [21.58, 0, 25.6, "z", 6.64, "#53e7ff"], [30.5, 13.48, 6.6, "x", 3.24, "#53e7ff"], [30.5, 16.52, 6.6, "x", 3.24, "#53e7ff"], [18.48, 31.5, 8.6, "z", 3.24, "#ffb13d"], [21.52, 31.5, 8.6, "z", 3.24, "#ffb13d"], [30.5, -19.52, 6.6, "x", 3.24, "#7dff8a"], [30.5, -16.48, 6.6, "x", 3.24, "#7dff8a"], [23.48, -31.5, 8.6, "z", 3.24, "#ff4fb4"], [26.52, -31.5, 8.6, "z", 3.24, "#ff4fb4"]] as const) T((s) => lightBox(axis === "x" ? l : 0.08, 0.1, axis === "x" ? 0.08 : l, x * s, y, z * s, c));
  glow.ground(20, 0, 5, 5, "#c06bff", 0.35); glow.ground(-20, 0, 5, 5, "#c06bff", 0.35);
  // ceiling lights
  for (const t of cityTubes) {
    const dx = Math.sin(t.yaw), dz = Math.cos(t.yaw), ex = Math.abs(dx) * t.len * 0.5, ez = Math.abs(dz) * t.len * 0.5;
    lightBox(0.16, 0.08, t.len, t.x, t.y - 0.07, t.z, t.color, t.yaw); b.add(bx(0.3, 0.05, t.len + 0.2), "#4a558e", t.x, t.y - 0.02, t.z, 0, t.yaw, 0, false);
    glow.level(t.x, t.floor + 0.035, t.z, 3.4 + ex, 3.4 + ez, t.color, 0.34); glow.level(t.x, t.y - 0.012, t.z, 1.6 + ex, 1.6 + ez, t.color, 0.3); halo(t.x, t.y - 0.2, t.z, 1.6, t.color, 0.25);
  }
  // game cabinets: glowing screens with plain stripes
  for (const [i, x] of [16.6, 17.8, 19, 20.2].entries()) T((s) => { for (const e of [-1, 1]) { const c = ["#7dff8a", "#ffe14d", "#ff4fb4", "#53e7ff"][i], z = (21.6 + e * 0.465) * s; lightBox(0.7, 0.55, 0.02, x * s, 1.5, z, "#1d2352"); for (let j = 0; j < 3; j++) lightBox(0.5 - j * 0.13, 0.08, 0.03, x * s, 1.36 + j * 0.14, z, c); lightBox(0.8, 0.14, 0.03, x * s, 1.93, z, c); } });
  // market: bulbs on strings, goods on the counters
  const bulbs = ["#ffd98a", "#ff8ad0", "#7fe8ff", "#a8ff9a"];
  T((s) => { for (const [z, k] of [[38, 0], [43.4, 1], [48, 2]]) for (let i = 0; i <= 12; i++) { const u = i / 12, x = 8.6 + u * 17.4, y = 3.02 - Math.sin((u * 2 % 1) * Math.PI) * 0.34; neon.push(tinted(new THREE.IcosahedronGeometry(0.085, 0).translate(x * s, y, z * s), bulbs[(i + k) % 4])); } });
  const gr = rng(12); T((s) => { for (const [x, z] of [[11.4, 39.4], [17.2, 46.6], [23.2, 39.6]]) for (let i = 0; i < 7; i++) b.add(i % 2 ? new THREE.IcosahedronGeometry(0.13, 1) : bx(0.26, 0.2, 0.3), ["#ff9a5c", "#ffd04f", "#7dd89a", "#c79bff"][i % 4], (x - 1.4 + i * 0.46) * s, 1.4, (z + (gr() - 0.5) * 0.4) * s, 0, gr(), 0); });
  // doorways: frame, striped awning over street doors, mat of light
  for (const d of cityDoors) {
    const tx = Math.cos(d.yaw), tz = -Math.sin(d.yaw), nx = Math.sin(d.yaw), nz = Math.cos(d.yaw), top = d.y < 1 ? 3.18 : 6.58, h = top - d.y;
    for (const s of [-1, 1]) b.add(bx(0.13, h, 0.4), "#dfe4ff", d.x + tx * s * (d.w / 2 - 0.02) - nx * 0.15, d.y + h / 2, d.z + tz * s * (d.w / 2 - 0.02) - nz * 0.15, 0, d.yaw, 0);
    if (d.y > 1 || d.w > 3.5) continue;
    const n = Math.round(d.w / 0.42), w = d.w / n;
    for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * w; b.add(bx(w, 0.06, 1).rotateX(0.32), i % 2 ? "#f4f2ff" : "#ff6f9f", d.x + tx * o + nx * 0.5, 3.02, d.z + tz * o + nz * 0.5, 0, d.yaw, 0, false); }
  }
  // drainpipes and wall vents on the long blank walls
  cityFacades.forEach((f, i) => {
    if (f.style === "tower" || f.w < 2.6) return;
    const tx = Math.cos(f.yaw), tz = -Math.sin(f.yaw), nx = Math.sin(f.yaw), nz = Math.cos(f.yaw), o = f.w / 2 - 0.22, h = f.y1 - f.y0;
    b.add(new THREE.CylinderGeometry(0.075, 0.075, h, 8), "#6f7cc4", f.x + tx * o + nx * 0.1, f.y0 + h / 2, f.z + tz * o + nz * 0.1).add(bx(0.24, 0.09, 0.22), "#56629f", f.x + tx * o + nx * 0.1, f.y0 + h * 0.4, f.z + tz * o + nz * 0.1, 0, f.yaw, 0, false);
    if (f.y0 < 1 && i % 4 < 2) for (let k = 0; k < 4; k++) b.add(bx(0.7, 0.05, 0.08), "#c9d2f0", f.x - tx * (o - 0.5) + nx * 0.03, 2.62 + k * 0.1, f.z - tz * (o - 0.5) + nz * 0.03, 0, f.yaw, 0, false);
  });
  // goods on the shop shelves
  const goods = ["#ff9a5c", "#ffd04f", "#7dd89a", "#c79bff", "#6fe0ff", "#ff7ab8"];
  T((s) => { for (const [x, z] of [[20.4, -39.6], [23.8, -42.6]]) for (const e of [-1, 1]) for (let j = 0; j < 3; j++) {
    b.add(bx(0.16, 0.05, 2.9), "#dfe4ff", (x + e * 0.42) * s, 0.45 + j * 0.52, z * s, 0, 0, 0, false);
    for (let i = 0; i < 8; i++) { const h = 0.18 + gr() * 0.18; b.add(i % 3 ? bx(0.13, h, 0.22) : new THREE.CylinderGeometry(0.075, 0.075, h, 8), goods[(i + j * 2) % 6], (x + e * 0.42) * s, 0.475 + j * 0.52 + h / 2, (z - 1.22 + i * 0.35) * s, 0, 0, 0, false); }
  } });
  // crane arm, cables, hazard bands, ceiling pipes, manhole grates
  T((s) => {
    b.add(bx(34, 0.7, 0.7), "#ffc23d", (53.2 - 11) * s, 29.4, -22 * s).add(bx(2.4, 1.6, 1.4), "#8f9ad8", (53.2 + 5) * s, 28.4, -22 * s).add(bx(0.06, 12, 0.06), "#2b3262", 38 * s, 23, -22 * s).add(bx(2.4, 0.3, 1.2), "#ff9a5c", 38 * s, 17, -22 * s);
    halo((53.2 - 28) * s, 30, -22 * s, 2.2, "#ff4a4a", 0.8, 2.6); halo(53.2 * s, 30.6, -22 * s, 2.2, "#ff4a4a", 0.8, 0.4); lightBox(0.4, 0.4, 0.4, (53.2 - 28) * s, 29.9, -22 * s, "#ff5a5a");
    for (let i = 0; i < 5; i++) b.add(bx(0.93, 0.26, 0.93), "#2b3262", 53.2 * s, 0.4 + i * 0.56, -22 * s, 0, 0, 0, false);
  });
  for (const [x, z] of GRATES) { b.add(bx(1.1, 0.03, 1.1), "#39427c", x, 0.012, z, 0, 0, 0, false); for (let i = -2; i <= 2; i++) b.add(bx(0.09, 0.02, 0.9), "#1c2150", x + i * 0.2, 0.035, z, 0, 0, 0, false); }
  const m = b.build(), solid = ctx.own(toon({ vertexColors: true })), ink = ctx.own(outlineMaterial(INK, 0.9)), basic = ctx.own(new THREE.MeshBasicMaterial({ vertexColors: true }));
  ctx.own(m.solid); if (m.hull) ctx.own(m.hull); if (m.glow) ctx.own(m.glow);
  return modelGroup(m, solid, ink, basic);
}
const GRATES: [number, number][] = [[27.5, 0.4], [-27.5, -0.4], [0.6, 27], [-0.6, -27], [30.6, 21.5], [-30.6, -21.5], [30.6, -13], [-30.6, 13]];

function buildSigns(ctx: ThemeCtx, glow: Glow, time: { value: number }): THREE.Group {
  const root = new THREE.Group(), uniq = citySigns.filter((_, i) => i % 2 === 0), atlas = signAtlas(uniq), boards = new ModelBuilder(), p: number[] = [], u: number[] = [], f: number[] = []; // twins are stored in pairs
  ctx.own(atlas.tex);
  citySigns.forEach((s, i) => {
    const [u0, v0, u1, v1] = atlas.uv(i >> 1), tx = Math.cos(s.yaw), tz = -Math.sin(s.yaw), nx = Math.sin(s.yaw), nz = Math.cos(s.yaw), cx = s.x + nx * 0.14, cz = s.z + nz * 0.14;
    boards.add(new THREE.BoxGeometry(s.w + 0.16, s.h + 0.16, 0.14), "#39427c", s.x + nx * 0.06, s.y, s.z + nz * 0.06, 0, s.yaw, 0);
    for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { p.push(cx + tx * (a - 0.5) * s.w, s.y + (b - 0.5) * s.h, cz + tz * (a - 0.5) * s.w); u.push(a ? u1 : u0, b ? v1 : v0); f.push(i % 7 === 3 ? 1 + i : 0); }
    glow.wall(s.x + nx * 0.02, s.y, s.z + nz * 0.02, s.yaw, s.w * 0.95, s.h * 1.25 + 0.6, s.color, 0.4);
    const far = Math.min(3.4, 1.4 + s.h), alongX = Math.abs(nx) < 0.5; // reflection on the wet ground in front
    if (s.y < 8.5 || s.h > 4) glow.ground(s.x + nx * (far + 0.4), s.z + nz * (far + 0.4), alongX ? s.w * 0.62 : far, alongX ? far : s.w * 0.62, s.color, 0.42);
  });
  const g = ctx.own(new THREE.BufferGeometry()); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(u, 2)); g.setAttribute("aF", new THREE.Float32BufferAttribute(f, 1));
  root.add(new THREE.Mesh(g, ctx.own(new THREE.ShaderMaterial({
    uniforms: { map: { value: atlas.tex }, t: time }, vertexShader: `attribute float aF; varying vec2 vU; varying float vF; void main(){ vU = uv; vF = aF; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float t; varying vec2 vU; varying float vF; void main(){ float k = vF > 0.5 ? 0.45 + 0.55*step(0.18, fract(t*0.35 + vF*0.37)) : 1.0; gl_FragColor = vec4(texture2D(map, vU).rgb * k, 1.0);
      #include <colorspace_fragment>
    }` }))));
  const m = boards.build(); ctx.own(m.solid); ctx.own(m.hull!);
  root.add(modelGroup(m, ctx.own(toon({ vertexColors: true })), ctx.own(outlineMaterial(INK, 0.9)), ctx.own(new THREE.MeshBasicMaterial()), true));
  return root;
}

function build(ctx: ThemeCtx): ThemeScene {
  const root = new THREE.Group(), { own } = ctx, time = { value: 0 }, scale = { value: 800 }, camU = { value: new V() };
  const sky = buildSky(ctx), neon: THREE.BufferGeometry[] = [], glow = new Glow(), halos: number[] = [];
  root.add(sky, buildSkyline(ctx, neon), buildFacades(ctx, glow), buildPaint(ctx), buildDetails(ctx, neon, glow, halos), buildSigns(ctx, glow, time));
  root.add(new THREE.Mesh(own(merge(neon)), own(new THREE.MeshBasicMaterial({ vertexColors: true }))));
  const spot = own(glowTex());
  root.add(glow.build(ctx, spot));

  // Light cones under the lamps
  const cone = own(new THREE.CylinderGeometry(0.22, 2.1, 5, 20, 1, true).translate(0, -2.5, 0)), cones = own(new THREE.InstancedMesh(cone, own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `varying float vY; varying vec3 vC; void main(){ vY = uv.y; vC = instanceColor; gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying float vY; varying vec3 vC; void main(){ gl_FragColor = vec4(vC * 0.17 * vY * vY, 1.0); }`,
  })), cityLamps.length)), mt = new THREE.Matrix4(), cc = new THREE.Color();
  cityLamps.forEach((l, i) => { cones.setMatrixAt(i, mt.makeTranslation(l.x + Math.sin(l.yaw) * 1.3, l.y + 5, l.z + Math.cos(l.yaw) * 1.3)); cones.setColorAt(i, cc.set(l.color)); });
  cones.frustumCulled = false; cones.renderOrder = 3; root.add(cones);

  // Halos: soft round sprites around bright things
  const n = halos.length / 8, hp = new Float32Array(n * 3), hc = new Float32Array(n * 3), hs = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { hp.set(halos.slice(i * 8, i * 8 + 3), i * 3); hs[i * 2] = halos[i * 8 + 3]; hs[i * 2 + 1] = halos[i * 8 + 7]; hc.set(halos.slice(i * 8 + 4, i * 8 + 7), i * 3); }
  const hg = own(new THREE.BufferGeometry()); hg.setAttribute("position", new THREE.BufferAttribute(hp, 3)); hg.setAttribute("aC", new THREE.BufferAttribute(hc, 3)); hg.setAttribute("aS", new THREE.BufferAttribute(hs, 2));
  const hm = new THREE.Points(hg, own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { map: { value: spot }, uScale: scale, t: time },
    vertexShader: `attribute vec3 aC; attribute vec2 aS; uniform float uScale, t; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vC = aC * (aS.y > 0.0 ? 0.25 + 0.75*step(0.5, fract(t*0.5 + aS.y)) : 1.0); mv.z += 0.3; gl_Position = projectionMatrix * mv; gl_PointSize = min(uScale * aS.x / -mv.z, 420.0); }`,
    fragmentShader: `uniform sampler2D map; varying vec3 vC; void main(){ gl_FragColor = vec4(vC * texture2D(map, gl_PointCoord).r, 1.0); }`,
  })));
  hm.frustumCulled = false; hm.renderOrder = 4; root.add(hm);

  // Steam from the grates
  const SN = 14, sp = new Float32Array(GRATES.length * SN * 3), sr = new Float32Array(GRATES.length * SN), r = rng(66);
  GRATES.forEach(([x, z], g) => { for (let i = 0; i < SN; i++) { const k = g * SN + i; sp.set([x + (r() - 0.5) * 0.7, 0, z + (r() - 0.5) * 0.7], k * 3); sr[k] = i / SN + g * 0.13; } });
  const sg = own(new THREE.BufferGeometry()); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3)); sg.setAttribute("aR", new THREE.BufferAttribute(sr, 1));
  const steam = new THREE.Points(sg, own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uScale: scale, t: time },
    vertexShader: `attribute float aR; uniform float uScale, t; varying float vA; void main(){ float k = fract(t*0.16 + aR); vec4 mv = modelViewMatrix * vec4(position + vec3(sin(k*5.0+aR*9.0)*0.3 + k*0.5, 0.15 + k*2.6, k*0.3), 1.0); vA = smoothstep(0.0,0.15,k)*(1.0-k)*0.2*smoothstep(1.5,4.0,-mv.z); gl_Position = projectionMatrix * mv; gl_PointSize = min(uScale*(0.35+k*0.75)/-mv.z, 300.0); }`,
    fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); if (d > 0.5) discard; gl_FragColor = vec4(0.62,0.66,0.95, vA*smoothstep(0.5,0.32,d)); }`,
  })));
  steam.frustumCulled = false; steam.renderOrder = 5; root.add(steam);

  // Rain wraps around the camera and stops at the highest solid surface below it
  const RN = 3200, rp = new Float32Array(RN * 6), rk = new Float32Array(RN * 4), q = rng(77);
  for (let i = 0; i < RN; i++) { const x = q() * 36, y = q() * 20, z = q() * 36, k = q(); rp.set([x, y, z, x, y, z], i * 6); rk.set([k, 0, k, 1], i * 4); }
  const rg = own(new THREE.BufferGeometry()); rg.setAttribute("position", new THREE.BufferAttribute(rp, 3)); rg.setAttribute("aK", new THREE.BufferAttribute(rk, 2));
  const rain = new THREE.LineSegments(rg, own(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: time, uCam: camU, uRoof: { value: ctx.roof() }, uHalf: { value: ctx.map.half } },
    vertexShader: `attribute vec2 aK; uniform float t, uHalf; uniform vec3 uCam; uniform sampler2D uRoof; varying float vA; void main(){
      vec3 box = vec3(36.0,20.0,36.0), p = position + vec3(t*1.6, -t*(15.0+aK.x*5.0), t*0.6); p = uCam + mod(p - uCam, box) - box*0.5;
      vA = (1.0 - smoothstep(9.0,17.0,length(p-uCam))) * smoothstep(0.8,2.5,length(p-uCam)) * 0.34;
      if (max(abs(p.x),abs(p.z)) < uHalf && p.y < texture2D(uRoof, p.xz/(2.0*uHalf)+0.5).r) vA = 0.0;
      p += aK.y * vec3(-0.045,0.42,-0.017); gl_Position = projectionMatrix * viewMatrix * vec4(p,1.0); }`,
    fragmentShader: `varying float vA; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(0.72,0.82,1.0,vA); }`,
  })));
  rain.frustumCulled = false; rain.renderOrder = 6; root.add(rain);

  // The only real lights besides the moon
  for (const [x, y, z, c, i, d] of [[20, 2.4, 19, "#ff7ac8", 9, 12], [-20, 2.4, -19, "#ff7ac8", 9, 12]] as const) { const l = new THREE.PointLight(c, i, d, 1.3); l.position.set(x, y, z); root.add(l); }

  root.traverse((o) => { if (o !== sky) { o.updateMatrix(); o.matrixAutoUpdate = false; } });
  return {
    root,
    quality(k) { rain.geometry.setDrawRange(0, 2 * (k === "low" ? 900 : k === "medium" ? 2000 : RN)); },
    update(_dt, t, cam, pointScale) { sky.position.copy(cam); sky.material.uniforms.uTime.value = t; time.value = t % 3600; scale.value = pointScale; camU.value.copy(cam); },
  };
}

export const cityTheme: Theme = {
  light: { dir: MOON, color: "#b9c8ff", intensity: 1.35, sky: "#a9b6ff", ground: "#a792dc", hemi: 1.85 },
  fog: { color: FOG, near: 40, far: 250 }, foot: "#7f7fc4", dust: "#c9d2ff", snowCaps: false, gun: { sun: 1.7, hemi: 1.75 },
  surfaces: {
    asphalt: { tex: asphaltTex, metres: 14 }, stone: { tex: pavingTex, metres: 4 }, concrete: { tex: concreteTex, metres: 3.4 }, brick: { tex: brickTex, metres: 2.8 }, metal: { tex: metalTex, metres: 1.6 },
    wood: { tex: plankTex, metres: 3 }, glass: { tex: glassTex, metres: 2.4, emissive: "#4f7fe0", emissiveIntensity: 0.25 }, water: { tex: waterTex, metres: 4, emissive: "#2fb4ff", emissiveIntensity: 0.35 }, dirt: { tex: dirtTex, metres: 6 },
  },
  build,
};
