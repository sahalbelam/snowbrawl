// The parts every map has: solid pieces, sun and shadows, launch pads, pickups. The rest is the theme.
import * as THREE from "three";
import type { GameMap, Piece } from "../../shared/map";
import { rampPoints, type SimWorld } from "../../shared/world";
import { roofTexture, type Theme, type ThemeScene } from "./theme";
import { INK, ModelBuilder, canvasTex, hullOf, merge, modelGroup, outlineMaterial, toon } from "./toon";

function pieceGeometry(p: Piece, theme: Theme): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  switch (p.s) {
    case "box": {
      g = new THREE.BoxGeometry(p.half.x * 2, p.half.y * 2, p.half.z * 2).toNonIndexed();
      break;
    }
    case "cyl": g = new THREE.CylinderGeometry(p.r, p.r, p.hh * 2, 72).toNonIndexed(); break;
    case "ball": {
      // Mounds are mostly buried: only build the cap that shows, with the same smoothness.
      const cap = p.pos.y < 0 && p.pos.y + p.r > 0 ? Math.acos(Math.max(-1, Math.min(1, (-0.15 - p.pos.y) / p.r))) : Math.PI;
      g = new THREE.SphereGeometry(p.r, 72, Math.max(10, Math.ceil((cap / Math.PI) * 64)), 0, Math.PI * 2, 0, cap).toNonIndexed();
      break;
    }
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
  const pos = g.getAttribute("position"), n = g.getAttribute("normal"), uv = new Float32Array(pos.count * 2), m = theme.surfaces[p.mat]?.metres ?? 4;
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
const covered = (p: Piece, all: readonly Piece[]) => all.some((q) => q.s === "box" && q !== p && q.mat !== "clip" && Math.abs(q.pos.y - q.half.y - top(p)) < 0.06 &&
  Math.abs(q.pos.x - p.pos.x) < q.half.x && Math.abs(q.pos.z - p.pos.z) < q.half.z);

function buildStatic(map: GameMap, theme: Theme, disposables: { dispose(): void }[]): THREE.Group {
  const root = new THREE.Group();
  const buckets = new Map<string, { p: number[]; n: number[]; u: number[]; c: number[] }>();
  const hulls: THREE.BufferGeometry[] = [], trims: THREE.BufferGeometry[] = [];
  const dark = new THREE.Color(theme.foot), white = new THREE.Color("#ffffff"), col = new THREE.Color();
  for (const p of map.pieces) {
    if (p.mat === "clip") continue;
    const g = pieceGeometry(p, theme), pos = g.getAttribute("position"), n = g.getAttribute("normal"), uv = g.getAttribute("uv");
    g.computeBoundingBox();
    const y0 = Math.max(0, g.boundingBox!.min.y), hgt = Math.max(0.6, Math.min(2.6, g.boundingBox!.max.y - y0));
    const isFloor = p.s === "box" && p.half.x > map.half && p.half.z > map.half, capped = theme.snowCaps && p.s === "box" && p.mat === "stone" && !covered(p, map.pieces);
    for (let i = 0; i < pos.count; i += 3) {
      const up = n.getY(i) > 0.7, mat = capped && up ? "snow" : p.mat;
      let b = buckets.get(mat);
      if (!b) buckets.set(mat, (b = { p: [], n: [], u: [], c: [] }));
      const k = capped && up ? (theme.surfaces.stone?.metres ?? 4) / (theme.surfaces.snow?.metres ?? 12) : 1;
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
    if (theme.snowCaps && p.s === "box" && !isFloor && p.mat !== "ice" && !covered(p, map.pieces) && top(p) > 0.9)
      for (const [w, d, a] of [[p.half.x, p.half.z, 0], [p.half.z, p.half.x, Math.PI / 2], [p.half.x, p.half.z, Math.PI], [p.half.z, p.half.x, -Math.PI / 2]]) {
        const h = Math.min(0.34, p.half.y * 1.4), q = new THREE.PlaneGeometry(w * 2 + 0.024, h), qu = q.getAttribute("uv");
        for (let i = 0; i < qu.count; i++) qu.setX(i, qu.getX(i) * w * 0.8 + p.pos.x * 0.37 + a);
        q.translate(0, p.half.y - h / 2 + 0.012, d + 0.012).rotateY(a + p.yaw).translate(p.pos.x, p.pos.y, p.pos.z);
        trims.push(q.toNonIndexed());
      }
    g.dispose();
  }
  for (const [mat, b] of buckets) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(b.u, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3));
    const d = theme.surfaces[mat as Piece["mat"]], tex = d?.tex?.() ?? null;
    const m = toon({ map: tex, vertexColors: true, color: d?.color ?? "#ffffff" });
    if (d?.emissive) { m.emissive.set(d.emissive); m.emissiveIntensity = d.emissiveIntensity ?? 0.12; }
    if (d?.transparent) { m.transparent = true; m.opacity = d.transparent; }
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = !d?.transparent; mesh.receiveShadow = true;
    root.add(mesh);
    disposables.push(g, m); if (tex) disposables.push(tex);
  }
  const hull = merge(hulls), hm = outlineMaterial(INK, 0.9);
  root.add(new THREE.Mesh(hull, hm));
  disposables.push(hull, hm);
  if (trims.length) {
    const drip = canvasTex(256, 64, (c, r) => {
      c.fillStyle = "#fff"; c.fillRect(0, 0, 256, 18);
      for (let i = 0; i < 8; i++) { const h = 24 + r() * 32; c.beginPath(); c.roundRect(i * 32 - 1, -20, 34, h + 20, 16); c.fill(); }
    }, 3);
    drip.wrapT = THREE.ClampToEdgeWrapping;
    const tg = merge(trims), tm = toon({ map: drip, alphaTest: 0.5, color: "#f7fbff", side: THREE.FrontSide });
    const tmesh = new THREE.Mesh(tg, tm); tmesh.receiveShadow = true;
    root.add(tmesh);
    disposables.push(drip, tg, tm);
  }
  root.traverse((o) => { o.matrixAutoUpdate = false; });
  return root;
}

const PAD_VS = `varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;

export class Arena {
  readonly root = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  private disposables: { dispose(): void }[] = [];
  private scene: ThemeScene;
  private padTime = { value: 0 };
  private shadowEvery = 1; private frame = 0; // most of the shadow map is static: slower PCs refresh it less often
  private pickups: { g: THREE.Group; on: number; base: number }[] = [];

  constructor(private map: GameMap, theme: Theme, sim: SimWorld) {
    const own = <T extends { dispose(): void }>(x: T) => { this.disposables.push(x); return x; }, L = theme.light;
    let roof: THREE.DataTexture | null = null;
    this.scene = theme.build({ map, sim, own, roof: () => (roof ??= own(roofTexture(sim))) });
    this.root.add(buildStatic(map, theme, this.disposables), this.scene.root, new THREE.HemisphereLight(L.sky, L.ground, L.hemi));
    const sun = (this.sun = new THREE.DirectionalLight(L.color, L.intensity)), reach = map.half * 1.31;
    sun.position.copy(L.dir).multiplyScalar(map.half * 2.5);
    sun.castShadow = true; sun.shadow.autoUpdate = false;
    const c = sun.shadow.camera;
    c.left = c.bottom = -reach; c.right = c.top = reach; c.near = map.half * 0.4; c.far = map.half * 4.8;
    sun.shadow.bias = -0.00006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 1.6;
    this.root.add(sun, sun.target);
    this.buildPads(); this.buildPickups();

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
    for (const p of this.map.pads) {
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
    for (const p of this.map.pickups) {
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
    this.scene.quality(q);
    this.shadowEvery = q === "low" ? 3 : q === "medium" ? 2 : 1;
    const s = q === "low" ? 1536 : q === "medium" ? 3072 : 4096, sh = this.sun.shadow;
    if (sh.mapSize.x !== s) { sh.mapSize.set(s, s); sh.map?.dispose(); sh.map = null; }
  }

  update(dt: number, time: number, cam: THREE.Vector3, on: boolean[], pxHeight: number, tanHalf: number) {
    if (this.frame++ % this.shadowEvery === 0) this.sun.shadow.needsUpdate = true;
    this.scene.update(dt, time, cam, pxHeight / (2 * tanHalf));
    this.padTime.value = time;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i], want = on[i] ? 1 : 0;
      p.on += (want - p.on) * Math.min(1, dt * 12);
      p.g.visible = p.on > 0.03;
      p.g.scale.setScalar(p.on); p.g.rotation.y = time * 1.6 + i; p.g.position.y = p.base + Math.sin(time * 2.2 + i) * 0.08;
    }
  }
  dispose() { for (const d of this.disposables) d.dispose(); this.sun.shadow.map?.dispose(); }
}
