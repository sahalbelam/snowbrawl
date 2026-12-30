// Static arena, sky, scenery, pads, pickups and snowfall.
import * as THREE from "three";
import { ARENA, PADS, PICKUPS, PIECES, type Piece } from "../../shared/map";
import { rng } from "../../shared/weapons";
import { rampPoints } from "../../shared/world";
import {
  INK, ModelBuilder, canvasTex, hullOf, iceTex, merge, modelGroup, outlineMaterial, snowTex, stoneTex, toon, woodTex,
} from "./toon";

export const SUN_DIR = new THREE.Vector3(0.52, 0.78, 0.34).normalize();
export const HORIZON = "#d3eaff";
const METRES: Record<string, number> = { snow: 12, stone: 4, wood: 3, ice: 5, metal: 2 }; // one texture repeat

function pieceGeometry(p: Piece): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  switch (p.s) {
    case "box": {
      g = new THREE.BoxGeometry(p.half.x * 2, p.half.y * 2, p.half.z * 2).toNonIndexed();
      break;
    }
    case "cyl": g = new THREE.CylinderGeometry(p.r, p.r, p.hh * 2, 72).toNonIndexed(); break;
    case "ball": g = new THREE.SphereGeometry(p.r, 96, 64).toNonIndexed(); break;
    case "ramp": {
      const q = rampPoints(p.w, p.l, p.h), v = (i: number) => [q[i * 3], q[i * 3 + 1], q[i * 3 + 2]];
      // 0:-x-z 1:+x-z 2:-x+z 3:+x+z (bottom) 4:-x+z 5:+x+z (top)
      const tri = [[0, 4, 5], [0, 5, 1], [0, 1, 3], [0, 3, 2], [2, 3, 5], [2, 5, 4], [0, 2, 4], [1, 5, 3]];
      g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(tri.flatMap((t) => t.flatMap(v)), 3));
      g.computeVertexNormals();
    }
  }
  // World-scaled uv, taken before the yaw so that the pattern follows the piece.
  const pos = g.getAttribute("position"), n = g.getAttribute("normal"), uv = new Float32Array(pos.count * 2), m = METRES[p.mat] ?? 4;
  for (let i = 0; i < pos.count; i += 3) {
    const nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let j = i; j < i + 3; j++) {
      const x = pos.getX(j) + p.pos.x, y = pos.getY(j) + p.pos.y, z = pos.getZ(j) + p.pos.z;
      const [a, b] = ny > Math.max(nx, nz) ? [x, z] : nx > nz ? [z, y] : [x, y];
      uv[j * 2] = a / m; uv[j * 2 + 1] = b / m;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if ("yaw" in p) g.rotateY(p.yaw);
  g.translate(p.pos.x, p.pos.y, p.pos.z);
  return g;
}

const top = (p: Piece) => (p.s === "box" ? p.pos.y + p.half.y : 0);
/** Is something resting on the top of this box (a roof on its walls)? */
const covered = (p: Piece) => PIECES.some((q) => q.s === "box" && q !== p && q.mat !== "clip" && Math.abs(q.pos.y - q.half.y - top(p)) < 0.06 &&
  Math.abs(q.pos.x - p.pos.x) < q.half.x && Math.abs(q.pos.z - p.pos.z) < q.half.z);

function buildStatic(disposables: { dispose(): void }[]): THREE.Group {
  const root = new THREE.Group();
  const buckets = new Map<string, { p: number[]; n: number[]; u: number[]; c: number[] }>();
  const hulls: THREE.BufferGeometry[] = [], trims: THREE.BufferGeometry[] = [];
  const dark = new THREE.Color("#8d9ad6"), white = new THREE.Color("#ffffff"), col = new THREE.Color();
  for (const p of PIECES) {
    if (p.mat === "clip") continue;
    const g = pieceGeometry(p), pos = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv");
    g.computeBoundingBox();
    const y0 = Math.max(0, g.boundingBox!.min.y), hgt = Math.max(0.6, Math.min(2.6, g.boundingBox!.max.y - y0));
    const isFloor = p.s === "box" && p.half.x > 38, capped = p.s === "box" && p.mat === "stone" && !covered(p);
    for (let i = 0; i < pos.count; i += 3) {
      const up = n.getY(i) > 0.7, mat = capped && up ? "snow" : p.mat;
      let b = buckets.get(mat);
      if (!b) buckets.set(mat, (b = { p: [], n: [], u: [], c: [] }));
      const k = capped && up ? METRES.stone / METRES.snow : 1;
      for (let j = i; j < i + 3; j++) {
        b.p.push(pos.getX(j), pos.getY(j), pos.getZ(j)); b.n.push(n.getX(j), n.getY(j), n.getZ(j));
        b.u.push(uv.getX(j) * k, uv.getY(j) * k);
        // Cheap ambient occlusion: walls get darker towards their foot.
        const t = up || p.s === "ball" ? 1 : Math.min(1, Math.max(0, (pos.getY(j) - y0) / hgt));
        col.copy(dark).lerp(white, 0.42 + 0.58 * t);
        if (p.tint) col.multiply(new THREE.Color(p.tint));
        b.c.push(col.r, col.g, col.b);
      }
    }
    if (!isFloor && p.s !== "ball" && !(p.s === "cyl" && p.hh < 0.1)) hulls.push(hullOf(g));
    // Drooping snow along the top edges
    if (p.s === "box" && !isFloor && p.mat !== "ice" && !covered(p) && top(p) > 0.9)
      for (const [w, d, a] of [[p.half.x, p.half.z, 0], [p.half.z, p.half.x, Math.PI / 2], [p.half.x, p.half.z, Math.PI], [p.half.z, p.half.x, -Math.PI / 2]]) {
        const h = Math.min(0.34, p.half.y * 1.4), q = new THREE.PlaneGeometry(w * 2 + 0.024, h), qu = q.getAttribute("uv");
        for (let i = 0; i < qu.count; i++) qu.setX(i, qu.getX(i) * w * 0.8 + p.pos.x * 0.37 + a);
        q.translate(0, p.half.y - h / 2 + 0.012, d + 0.012).rotateY(a + p.yaw).translate(p.pos.x, p.pos.y, p.pos.z);
        trims.push(q.toNonIndexed());
      }
    g.dispose();
  }
  const maps: Record<string, () => THREE.Texture> = { snow: snowTex, stone: stoneTex, wood: woodTex, ice: iceTex };
  for (const [mat, b] of buckets) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.u, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3));
    const map = maps[mat]?.() ?? null, m = toon({ map, vertexColors: true });
    if (mat === "ice") { m.emissive.set("#3fb4e6"); m.emissiveIntensity = 0.12; }
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    disposables.push(g, m); if (map) disposables.push(map);
  }
  const hull = merge(hulls), hm = outlineMaterial(INK, 0.9);
  root.add(new THREE.Mesh(hull, hm));
  const drip = canvasTex(256, 64, (c, r) => {
    c.fillStyle = "#fff"; c.fillRect(0, 0, 256, 18);
    for (let i = 0; i < 8; i++) { const h = 24 + r() * 32; c.beginPath(); c.roundRect(i * 32 - 1, -20, 34, h + 20, 16); c.fill(); }
  }, 3);
  drip.wrapT = THREE.ClampToEdgeWrapping;
  const tg = merge(trims), tm = toon({ map: drip, alphaTest: 0.5, color: "#f7fbff", side: THREE.FrontSide });
  const tmesh = new THREE.Mesh(tg, tm); tmesh.receiveShadow = true;
  root.add(tmesh);
  disposables.push(hull, hm, drip, tg, tm);
  root.traverse((o) => { o.matrixAutoUpdate = false; });
  return root;
}

function buildSky(disposables: { dispose(): void }[]): THREE.Mesh {
  const g = new THREE.SphereGeometry(400, 48, 32);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: SUN_DIR }, uH: { value: new THREE.Color(HORIZON) }, uTime: { value: 0 } },
    vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w * 0.99999; }`,
    fragmentShader: `
      uniform vec3 uSun, uH; uniform float uTime; varying vec3 vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return noise(p)*0.55 + noise(p*2.1+3.7)*0.28 + noise(p*4.3+9.1)*0.17; }
      void main(){
        vec3 d = normalize(vD); float h = max(d.y, 0.0);
        vec3 c = mix(uH, vec3(0.20,0.50,0.92), smoothstep(0.0, 0.55, h));
        c = mix(c, vec3(0.055,0.24,0.68), smoothstep(0.45, 1.0, h));
        vec2 q = d.xz / (h + 0.22) * 1.5 + uTime * 0.006;
        float n = fbm(q), k = smoothstep(0.02, 0.18, h);
        c = mix(c, vec3(0.80,0.90,1.0), smoothstep(0.545, 0.565, n) * k * 0.75);
        c = mix(c, vec3(1.0), smoothstep(0.605, 0.625, n) * k * 0.9);
        float s = dot(d, uSun);
        c += vec3(1.0,0.85,0.55) * (pow(max(s,0.0), 60.0) * 0.35);
        c = mix(c, vec3(1.0,0.97,0.86), smoothstep(0.9983, 0.9987, s));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  disposables.push(g, m);
  return mesh;
}

function buildScenery(disposables: { dispose(): void }[]): THREE.Group {
  const root = new THREE.Group(), r = rng(42);
  // Mountains: faceted cones, two light tones, snow caps. Colours already contain the haze.
  const p: number[] = [], c: number[] = [], haze = new THREE.Color("#b9d9fb"), col = new THREE.Color(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let ring = 0; ring < 2; ring++) {
    const N = ring ? 22 : 17;
    for (let i = 0; i < N; i++) {
      const a = ((i + r() * 0.5) / N) * Math.PI * 2, R = ring ? 300 : 190, cx = Math.cos(a) * R, cz = Math.sin(a) * R;
      const h = (ring ? 95 : 48) * (0.65 + r() * 0.6), w = h * (0.85 + r() * 0.45), S = 8, L = 4;
      const v: THREE.Vector3[][] = [];
      for (let l = 0; l <= L; l++) {
        v.push([]);
        for (let s = 0; s < S; s++) {
          const t = l / L, rad = w * (1 - t) * (0.8 + r() * 0.4), an = (s / S) * Math.PI * 2;
          v[l].push(new THREE.Vector3(cx + Math.cos(an) * rad, h * t - 4 + (l === 0 || l === L ? 0 : (r() - 0.5) * h * 0.13), cz + Math.sin(an) * rad));
        }
      }
      for (let l = 0; l < L; l++) for (let s = 0; s < S; s++) {
        const s2 = (s + 1) % S;
        for (const t of [[v[l][s], v[l + 1][s], v[l][s2]], [v[l][s2], v[l + 1][s], v[l + 1][s2]]]) {
          const n = e1.subVectors(t[1], t[0]).cross(e2.subVectors(t[2], t[0])).normalize();
          const lit = n.dot(SUN_DIR) > 0.12, cap = l >= 2 || (l === 1 && r() < 0.45);
          col.set(cap ? (lit ? "#ffffff" : "#a9c4f0") : lit ? "#7f9bd6" : "#5a74b8").lerp(haze, ring ? 0.6 : 0.34);
          for (const q of t) { p.push(q.x, q.y, q.z); c.push(col.r, col.g, col.b); }
        }
      }
    }
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); mg.setAttribute("color", new THREE.Float32BufferAttribute(c, 3));
  const mm = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
  root.add(new THREE.Mesh(mg, mm));
  // Snow plain beyond the walls
  const og = new THREE.RingGeometry(39, 330, 64, 1).rotateX(-Math.PI / 2).translate(0, -0.1, 0), om = new THREE.MeshBasicMaterial({ color: "#e6f1ff" });
  root.add(new THREE.Mesh(og, om));
  // Pines
  const b = new ModelBuilder();
  b.add(new THREE.CylinderGeometry(0.35, 0.45, 2, 8), "#7a4a33", 0, 1, 0);
  for (let i = 0; i < 4; i++) {
    const R = 2.5 - i * 0.55;
    b.add(new THREE.ConeGeometry(R, 2.6, 9), i % 2 ? "#2f8f86" : "#277a78", 0, 2.6 + i * 1.65, 0, 0, i * 0.5, 0);
    b.add(new THREE.ConeGeometry(R * 0.62, 1.35, 9), "#f4faff", 0, 3.3 + i * 1.65, 0, 0, i * 0.5, 0, false);
  }
  const pine = b.build(), pm = toon({ vertexColors: true }), ph = outlineMaterial(INK, 0.7), N = 150;
  const im = new THREE.InstancedMesh(pine.solid, pm, N), io = new THREE.InstancedMesh(pine.hull!, ph, N), mt = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    let x = 0, z = 0;
    do { x = (r() - 0.5) * 170; z = (r() - 0.5) * 170; } while (Math.max(Math.abs(x), Math.abs(z)) < ARENA + 5);
    const k = 0.8 + r() * 0.9;
    mt.compose(e1.set(x, -0.2, z), q.setFromAxisAngle(up, r() * 6), s.set(k, k * (0.9 + r() * 0.35), k));
    im.setMatrixAt(i, mt); io.setMatrixAt(i, mt);
  }
  root.add(im, io);
  disposables.push(mg, mm, og, om, pine.solid, pine.hull!, pm, ph, im, io);
  return root;
}

const PAD_VS = `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

export class Arena {
  readonly root = new THREE.Group();
  readonly sun = new THREE.DirectionalLight("#fff4e2", 2.0);
  private disposables: { dispose(): void }[] = [];
  private sky: THREE.Mesh;
  private padTime = { value: 0 };
  private pickups: { g: THREE.Group; on: number; base: number }[] = [];
  private snow: THREE.Points; private snowU: Record<string, THREE.IUniform>;

  constructor() {
    this.root.add(buildStatic(this.disposables), (this.sky = buildSky(this.disposables)), buildScenery(this.disposables));
    this.root.add(new THREE.HemisphereLight("#d3e6ff", "#a9b8f0", 1.45));
    const sun = this.sun;
    sun.position.copy(SUN_DIR).multiplyScalar(90);
    sun.castShadow = true;
    const c = sun.shadow.camera;
    c.left = c.bottom = -47; c.right = c.top = 47; c.near = 20; c.far = 170;
    sun.shadow.bias = -0.00006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 1.6;
    this.root.add(sun, sun.target);
    this.buildPads(); this.buildPickups();

    // Snowfall wraps around the camera; flakes under roofs are hidden.
    const N = 4000, r = rng(77), pos = new Float32Array(N * 3), rnd = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos[i * 3] = r() * 44; pos[i * 3 + 1] = r() * 26; pos[i * 3 + 2] = r() * 44; rnd[i] = r(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aR", new THREE.BufferAttribute(rnd, 1));
    this.snowU = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 800 } };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.snowU,
      vertexShader: `attribute float aR; uniform float uTime, uScale; uniform vec3 uCam; varying float vA;
        bool under(vec3 p, vec2 c, vec2 h, float y){ return p.y < y && abs(p.x-c.x) < h.x && abs(p.z-c.y) < h.y; }
        void main(){
          vec3 box = vec3(44.0, 26.0, 44.0);
          vec3 p = position + vec3(sin(uTime*0.7+aR*40.0)*0.5 + uTime*0.7, -uTime*(1.3+aR*1.1), cos(uTime*0.6+aR*70.0)*0.5);
          p = uCam + mod(p - uCam, box) - box*0.5; 
          vec4 mv = viewMatrix * vec4(p,1.0); float d = -mv.z;
          vA = smoothstep(0.6,2.0,d) * (1.0 - smoothstep(14.0,21.0,length(p-uCam)));
          if (p.y < 0.02 || under(p, vec2(0.0,24.0), vec2(7.2,4.4), 3.6) || under(p, vec2(0.0,-24.0), vec2(7.2,4.4), 3.6) || under(p, vec2(0.0), vec2(5.5), 3.5)) vA = 0.0;
          gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uScale * (0.028 + 0.03*aR) / d, 1.0, 26.0);
        }`,
      fragmentShader: `varying float vA; void main(){ float r = length(gl_PointCoord-0.5); if (r > 0.5 || vA < 0.01) discard; gl_FragColor = vec4(1.0,1.0,1.0, vA*0.9*smoothstep(0.5,0.4,r)); }`,
    });
    this.snow = new THREE.Points(g, m);
    this.snow.frustumCulled = false; this.snow.renderOrder = 5;
    this.root.add(this.snow);
    this.disposables.push(g, m);
  }

  private buildPads() {
    const disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), beam = new THREE.CylinderGeometry(0.92, 0.92, 1.1, 40, 1, true).translate(0, 0.55, 0);
    const dm = new THREE.ShaderMaterial({
      transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { t: this.padTime }, vertexShader: PAD_VS,
      fragmentShader: `uniform float t; varying vec3 vP; void main(){ float r = length(vP.xz);
        float w = fract(r*2.2 - t*1.3), k = smoothstep(0.42,0.46,w)*smoothstep(0.98,0.94,w);
        vec3 c = mix(vec3(1.0,0.36,0.10), vec3(1.0,0.83,0.25), k); if (r > 0.88) c = vec3(0.012,0.018,0.05); 
        gl_FragColor = vec4(c,1.0); 
        #include <colorspace_fragment>
      }`,
    });
    const bm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: this.padTime }, vertexShader: PAD_VS,
      fragmentShader: `uniform float t; varying vec2 vUv; void main(){ float s = step(0.55, fract(vUv.y*2.5 - t*1.8)); 
        gl_FragColor = vec4(1.0,0.72,0.22, (0.16+0.3*s)*(1.0-vUv.y)); 
        #include <colorspace_fragment>
      }`,
    });
    for (const p of PADS) {
      const a = new THREE.Mesh(disc, dm), b = new THREE.Mesh(beam, bm);
      a.position.set(p.pos.x, p.pos.y + 0.025, p.pos.z); a.scale.setScalar(p.r * 1.08); b.position.copy(a.position); b.scale.set(p.r, 1, p.r);
      b.renderOrder = 4;
      this.root.add(a, b);
    }
    this.disposables.push(disc, beam, dm, bm);
  }

  private buildPickups() {
    const solid = toon({ vertexColors: true, emissive: "#ffffff", emissiveIntensity: 0.06 }), hull = outlineMaterial(INK, 1), glow = new THREE.MeshBasicMaterial({ vertexColors: true });
    const health = new ModelBuilder().add(new THREE.BoxGeometry(0.5, 0.4, 0.32), "#ffffff").add(new THREE.BoxGeometry(0.18, 0.06, 0.12), "#2d3b73", 0, 0.23, 0)
      .glow(new THREE.BoxGeometry(0.26, 0.09, 0.35), "#2fd36b").glow(new THREE.BoxGeometry(0.09, 0.26, 0.352), "#2fd36b").build();
    const nb = new ModelBuilder();
    for (const [x, z] of [[-0.15, 0.08], [0.15, 0.08], [0, -0.17]]) nb.add(new THREE.SphereGeometry(0.15, 16, 12), "#3d63e8", x, 0, z).add(new THREE.CylinderGeometry(0.045, 0.055, 0.09, 8), "#ffcf45", x, 0.17, z);
    const nades = nb.build();
    const ring = new THREE.RingGeometry(0.42, 0.56, 32).rotateX(-Math.PI / 2);
    const rh = new THREE.MeshBasicMaterial({ color: "#2fd36b", transparent: true, opacity: 0.85 }), rn = new THREE.MeshBasicMaterial({ color: "#4d7dff", transparent: true, opacity: 0.85 });
    for (const p of PICKUPS) {
      const h = p.type === "health", g = modelGroup(h ? health : nades, solid, hull, glow);
      const base = new THREE.Mesh(ring, h ? rh : rn);
      base.position.set(p.pos.x, p.pos.y + 0.03, p.pos.z);
      g.position.set(p.pos.x, p.pos.y + 0.75, p.pos.z);
      this.root.add(base, g);
      this.pickups.push({ g, on: 1, base: p.pos.y + 0.75 });
    }
    for (const m of [health, nades]) this.disposables.push(m.solid, m.hull!, ...(m.glow ? [m.glow] : []));
    this.disposables.push(solid, hull, glow, ring, rh, rn);
  }

  quality(q: "low" | "medium" | "high") {
    this.snow.geometry.setDrawRange(0, q === "low" ? 900 : q === "medium" ? 2200 : 4000);
    const s = q === "low" ? 1536 : q === "medium" ? 3072 : 4096, sh = this.sun.shadow;
    if (sh.mapSize.x !== s) { sh.mapSize.set(s, s); sh.map?.dispose(); sh.map = null; }
  }

  update(dt: number, time: number, cam: THREE.Vector3, on: boolean[], pxHeight: number, tanHalf: number) {
    this.sky.position.copy(cam);
    ((this.sky.material as THREE.ShaderMaterial).uniforms.uTime).value = time;
    this.padTime.value = time;
    this.snowU.uTime.value = time % 1000; (this.snowU.uCam.value as THREE.Vector3).copy(cam); this.snowU.uScale.value = pxHeight / (2 * tanHalf);
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i], want = on[i] ? 1 : 0;
      p.on += (want - p.on) * Math.min(1, dt * 12);
      p.g.visible = p.on > 0.03;
      p.g.scale.setScalar(p.on); p.g.rotation.y = time * 1.6 + i; p.g.position.y = p.base + Math.sin(time * 2.2 + i) * 0.08;
    }
  }
  dispose() { for (const d of this.disposables) d.dispose(); this.sun.shadow.map?.dispose(); }
}
