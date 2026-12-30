// Everything short-lived: particles, puffs, tracers, bullet marks, explosions, numbers.
// All pooled and instanced; nothing allocates once running.
import * as THREE from "three";
import { BULLET_LIFE, flyBullet, newBullet, ricochet, traceChar, traceWorld, type Bullet } from "../../shared/ballistics";
import type { Shot } from "../../shared/player";
import { KINDS, type V3 } from "../../shared/types";
import type { SimWorld } from "../../shared/world";
import type { CharView } from "../contract";
import { KIND_COLORS } from "./characters";
import { INK, canvasTex, merge, outlineMaterial, toon } from "./toon";
import { WEAPON_FLASH } from "./weaponModels";

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), A = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const rand = (a: number, b: number) => a + Math.random() * (b - a);

function instanced(g: THREE.BufferGeometry, m: THREE.Material, n: number): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, n);
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < n; i++) { im.setMatrixAt(i, ZERO); im.setColorAt(i, C.set("#fff")); }
  im.frustumCulled = false; im.count = 0;
  return im;
}

/** Little chunks with gravity and a bounce on the ground plane. */
class Chunks {
  readonly mesh: THREE.InstancedMesh;
  private d: Float32Array; private n = 0; private max: number;
  budget = 1;
  constructor(max: number, geo: THREE.BufferGeometry, mat: THREE.Material) { this.max = max; this.mesh = instanced(geo, mat, max); this.d = new Float32Array(max * 11); }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.Color, grav = 14, floor = 0.02) {
    if (this.budget < 1 && Math.random() > this.budget) return;
    const i = this.n < this.max ? this.n++ : (Math.random() * this.max) | 0;
    this.d.set([x, y, z, vx, vy, vz, size, life, life, grav, floor], i * 11);
    this.mesh.setColorAt(i, color); this.mesh.instanceColor!.needsUpdate = true;
  }
  burst(p: V3, n: V3, count: number, speed: number, size: number, life: number, color: string, grav = 14, floor = 0.02) {
    C.set(color);
    for (let i = 0; i < count; i++) {
      const s = speed * rand(0.35, 1);
      this.add(p.x, p.y, p.z, (n.x + rand(-0.8, 0.8)) * s, (n.y + rand(-0.4, 1)) * s, (n.z + rand(-0.8, 0.8)) * s, size * rand(0.5, 1.2), life * rand(0.6, 1.2), C, grav, floor);
    }
  }
  update(dt: number) {
    const d = this.d;
    for (let i = 0; i < this.n; i++) {
      const o = i * 11;
      d[o + 7] -= dt;
      if (d[o + 7] <= 0) { // swap with the last one
        const l = --this.n;
        if (l !== i) { d.copyWithin(o, l * 11, l * 11 + 11); this.mesh.getColorAt(l, C); this.mesh.setColorAt(i, C); this.mesh.instanceColor!.needsUpdate = true; i--; }
        continue;
      }
      d[o + 4] -= d[o + 9] * dt;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      if (d[o + 1] < d[o + 10] && d[o + 4] < 0) { d[o + 1] = d[o + 10]; d[o + 4] *= -0.35; d[o + 3] *= 0.6; d[o + 5] *= 0.6; }
      const t = d[o + 7] / d[o + 8], s = d[o + 6] * Math.min(1, t * 2.5);
      Q.set(d[o + 3] * 0.13 + i, d[o + 8] * 3, t * 4, 1).normalize();
      this.mesh.setMatrixAt(i, M.compose(P.set(d[o], d[o + 1], d[o + 2]), Q, S.set(s, s, s)));
    }
    this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.n = 0; this.mesh.count = 0; }
}

/** Solid toon clouds: grow fast, drift, then shrink to nothing. */
class Puffs {
  readonly mesh: THREE.InstancedMesh; readonly hull: THREE.InstancedMesh;
  private p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; r: number; t: number; life: number; c: THREE.Color }[] = [];
  private next = 0;
  constructor(private max: number, geo: THREE.BufferGeometry, mat: THREE.Material, hull: THREE.Material) {
    this.mesh = instanced(geo, mat, max); this.hull = instanced(geo, hull, max);
    for (let i = 0; i < max; i++) this.p.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, t: 1, life: 1, c: new THREE.Color() });
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, life: number, color: string, delay = 0) {
    const q = this.p[this.next];
    this.next = (this.next + 1) % this.max;
    q.x = x; q.y = y; q.z = z; q.vx = vx; q.vy = vy; q.vz = vz; q.r = r; q.t = -delay; q.life = life; q.c.set(color);
  }
  update(dt: number) {
    let n = 0; // only live puffs are drawn, packed to the front
    for (let i = 0; i < this.max; i++) {
      const q = this.p[i];
      if (q.t >= q.life) continue;
      q.t += dt;
      const k = q.t / q.life;
      if (k >= 1 || k < 0) continue;
      const drag = Math.exp(-3 * dt);
      q.vx *= drag; q.vz *= drag; q.vy = q.vy * drag + 0.6 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const s = q.r * (k < 0.25 ? 1 - (1 - k * 4) ** 3 : 1 - ((k - 0.25) / 0.75) ** 2);
      Q.setFromAxisAngle(UP, i * 1.7);
      M.compose(P.set(q.x, q.y, q.z), Q, S.set(s, s, s));
      this.mesh.setMatrixAt(n, M); this.hull.setMatrixAt(n, M); this.mesh.setColorAt(n, q.c); n++;
    }
    this.mesh.count = this.hull.count = n;
    if (n) this.mesh.instanceMatrix.needsUpdate = this.hull.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = true;
  }
  clear() { for (const q of this.p) q.t = q.life; this.mesh.count = this.hull.count = 0; }
}

interface Tracer { on: boolean; b: Bullet; shooter: number; ox: number; oy: number; oz: number; dist: number; few: boolean }
const MAX_TRACERS = 160, MAX_MARKS = 220, NUMS = 24;
const IMPACT: Record<string, { c: string; mark: string | null; sparks: boolean }> = {
  snow: { c: "#ffffff", mark: "#a9c6ee", sparks: false }, ice: { c: "#c9f5ff", mark: "#e9fdff", sparks: true }, stone: { c: "#b9c3e0", mark: "#4b5680", sparks: true },
  wood: { c: "#d08a4c", mark: "#5a3018", sparks: false }, metal: { c: "#ffd45e", mark: "#27314f", sparks: true }, grass: { c: "#7fc25a", mark: "#5b4a2e", sparks: false }, dirt: { c: "#a9794a", mark: "#5b3d22", sparks: false }, mud: { c: "#7d5b3c", mark: "#4a3322", sparks: false },
  water: { c: "#bdeeff", mark: null, sparks: false }, bark: { c: "#a8784a", mark: "#4a2c18", sparks: false }, leaves: { c: "#6fb04e", mark: "#3f5a24", sparks: false },
  asphalt: { c: "#8d93ab", mark: "#23283c", sparks: true }, concrete: { c: "#c3c8d8", mark: "#4a5068", sparks: true }, brick: { c: "#d9826a", mark: "#5b2a26", sparks: true },
  glass: { c: "#d6f6ff", mark: "#eafcff", sparks: true }, clip: { c: "#fff", mark: null, sparks: false },
};

export class Effects {
  readonly root = new THREE.Group();
  readonly chunks: Chunks; private sparks: Chunks; readonly puffs: Puffs;
  private tracers: Tracer[] = []; private tracerMesh: THREE.InstancedMesh; private nextTracer = 0;
  private marks: THREE.InstancedMesh; private nextMark = 0;
  private rings: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number; r: number }[] = [];
  private flashes: { s: THREE.Sprite; t: number }[] = []; private nextFlash = 0;
  private light = new THREE.PointLight("#ffd08a", 0, 14, 1.6); private boomLight = new THREE.PointLight("#ff9a3d", 0, 26, 1.4);
  private nums: { s: THREE.Sprite; c: CanvasRenderingContext2D; tex: THREE.CanvasTexture; t: number; vx: number; x: number; y: number; z: number; head: boolean }[] = []; private nextNum = 0;
  private junk: { dispose(): void }[] = [];
  shake = 0;

  constructor(public sim: SimWorld) {
    const rock = new THREE.IcosahedronGeometry(0.5, 0), ball = cloudGeometry();
    const cm = toon({ emissive: "#ffffff", emissiveIntensity: 0.05 }), sm = new THREE.MeshBasicMaterial(), pm = toon({ emissive: "#ffffff", emissiveIntensity: 0.12 }), ph = outlineMaterial(INK, 1);
    this.chunks = new Chunks(700, rock, cm); this.sparks = new Chunks(300, rock, sm); this.puffs = new Puffs(150, ball, pm, ph);
    const tg = new THREE.CylinderGeometry(0.5, 0.12, 1, 6).rotateX(Math.PI / 2), tm = new THREE.MeshBasicMaterial({ fog: false });
    this.tracerMesh = instanced(tg, tm, MAX_TRACERS); this.tracerMesh.count = MAX_TRACERS;
    for (let i = 0; i < MAX_TRACERS; i++) this.tracers.push({ on: false, b: { w: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, bounces: 0 }, shooter: 0, ox: 0, oy: 0, oz: 0, dist: 0, few: false });
    const mg = new THREE.CircleGeometry(1, 10), mm = new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.marks = instanced(mg, mm, MAX_MARKS); this.marks.count = MAX_MARKS;
    const rg = new THREE.RingGeometry(0.82, 1, 56).rotateX(-Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, depthWrite: false, side: THREE.DoubleSide }), m = new THREE.Mesh(rg, mat);
      m.visible = false; m.renderOrder = 4; this.root.add(m); this.rings.push({ m, mat, t: 1, r: 1 }); this.junk.push(mat);
    }
    const star = starTexture();
    for (let i = 0; i < 10; i++) {
      const sm2 = new THREE.SpriteMaterial({ map: star, transparent: true, depthWrite: false, fog: false }), s = new THREE.Sprite(sm2);
      s.visible = false; s.renderOrder = 6; this.root.add(s); this.flashes.push({ s, t: 0 }); this.junk.push(sm2);
    }
    for (let i = 0; i < NUMS; i++) {
      const cv = document.createElement("canvas"); cv.width = 160; cv.height = 96;
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false }), s = new THREE.Sprite(mat);
      s.visible = false; s.renderOrder = 9; this.root.add(s);
      this.nums.push({ s, c: cv.getContext("2d")!, tex, t: 1, vx: 0, x: 0, y: 0, z: 0, head: false }); this.junk.push(tex, mat);
    }
    this.root.add(this.chunks.mesh, this.sparks.mesh, this.puffs.mesh, this.puffs.hull, this.tracerMesh, this.marks, this.light, this.boomLight);
    this.junk.push(rock, ball, cm, sm, pm, ph, tg, tm, mg, mm, rg, star, this.chunks.mesh, this.sparks.mesh, this.puffs.mesh, this.puffs.hull, this.tracerMesh, this.marks);
  }

  /** `muzzle` is where the shot should visually start; it blends into the true path over the first metres. */
  shot(s: Shot, muzzle: THREE.Vector3, shooter: number, own: boolean) {
    const few = s.dirs.length > 1;
    for (const d of s.dirs) {
      const t = this.tracers[this.nextTracer], i = this.nextTracer;
      this.nextTracer = (this.nextTracer + 1) % MAX_TRACERS;
      t.on = true; this.done[i] = 0; t.b = newBullet(s.w, s.o, d); t.shooter = shooter; t.dist = 0; t.few = few;
      t.ox = muzzle.x - s.o.x; t.oy = muzzle.y - s.o.y; t.oz = muzzle.z - s.o.z;
      this.tracerMesh.setColorAt(i, C.set(WEAPON_FLASH[s.w])); this.tracerMesh.instanceColor!.needsUpdate = true;
    }
    if (!own) {
      const f = this.flashes[this.nextFlash]; this.nextFlash = (this.nextFlash + 1) % this.flashes.length;
      f.t = 0.055; f.s.visible = true; f.s.position.copy(muzzle); f.s.material.rotation = Math.random() * 6; f.s.material.color.set(WEAPON_FLASH[s.w]);
      f.s.scale.setScalar(few ? 1.1 : 0.75);
    }
    this.light.position.copy(muzzle); this.light.color.set(WEAPON_FLASH[s.w]); this.light.intensity = few ? 11 : 6;
  }

  private impact(p: V3, n: V3, mat: string, onProp: boolean, w: number, few: boolean) {
    const k = IMPACT[mat] ?? IMPACT.snow, big = w === 2 ? 1.6 : 1, floor = p.y > 0.3 ? -9 : 0.02;
    this.chunks.burst(p, n, few ? 3 : 7 * big, 3.4 * big, 0.085 * big, 0.5, k.c, 14, floor);
    if (k.sparks) this.sparks.burst(p, n, few ? 2 : 5, 6, 0.04, 0.25, mat === "ice" ? "#7feaff" : "#ffc24a", 9, floor);
    if (!few || Math.random() < 0.4) this.puffs.add(p.x + n.x * 0.08, p.y + n.y * 0.08, p.z + n.z * 0.08, n.x * 1.1, n.y * 1.1 + 0.3, n.z * 1.1, 0.13 * big, 0.32, mat === "wood" ? "#ecc597" : "#f3f8ff");
    if (k.mark && !onProp) {
      const i = this.nextMark; this.nextMark = (this.nextMark + 1) % MAX_MARKS;
      const s = rand(0.035, 0.055) * big;
      this.marks.setMatrixAt(i, M.compose(P.set(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006), Q.setFromUnitVectors(Z, A.set(n.x, n.y, n.z)), S.set(s, s, s)));
      this.marks.setColorAt(i, C.set(k.mark)); this.marks.instanceMatrix.needsUpdate = true; this.marks.instanceColor!.needsUpdate = true;
    }
  }

  private flyTracers(dt: number, chars: CharView[], cam: THREE.Vector3) {
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    let any = false;
    for (let i = 0; i < MAX_TRACERS; i++) {
      const t = this.tracers[i];
      if (!t.on) continue;
      any = true;
      const b = t.b;
      const d0 = t.dist;
      for (let s = 0; s < steps && t.on; s++) {
        const from = b as V3, end = flyBullet(b, h), hit = traceWorld(this.sim, from, end);
        let best = hit ? hit.t : 2, who: CharView | null = null;
        for (const c of chars) {
          if (c.id === t.shooter) continue;
          const r = traceChar(from, end, c, c, KINDS[c.kind].scale);
          if (r && r.t < best) { best = r.t; who = c; }
        }
        if (who) {
          const p = { x: b.x + (end.x - b.x) * best, y: b.y + (end.y - b.y) * best, z: b.z + (end.z - b.z) * best };
          const l = Math.hypot(b.vx, b.vy, b.vz);
          this.chunks.burst(p, { x: -b.vx / l, y: 0.2, z: -b.vz / l }, t.few ? 2 : 6, 3, 0.1, 0.55, who.kind ? KIND_COLORS[who.kind].base : "#ffffff");
          b.x = p.x; b.y = p.y; b.z = p.z; t.dist += best * l * h; t.on = false;
        } else if (hit) {
          t.dist += best * Math.hypot(end.x - b.x, end.y - b.y, end.z - b.z);
          this.impact(hit.p, hit.n, hit.mat, !!hit.collider.parent(), b.w, t.few);
          if (ricochet(b, hit)) { this.sparks.burst(hit.p, hit.n, 6, 8, 0.045, 0.3, "#ffe28a", 9, -9);  t.ox = t.oy = t.oz = 0; }
          else { b.x = hit.p.x; b.y = hit.p.y; b.z = hit.p.z; t.on = false; }
        } else {
          t.dist += Math.hypot(end.x - b.x, end.y - b.y, end.z - b.z);
          b.x = end.x; b.y = end.y; b.z = end.z;
          if (b.age > BULLET_LIFE || b.y < -5 || Math.abs(b.x) > 90 || Math.abs(b.z) > 90) t.on = false;
        }
      }
      // Streak from slightly behind the bullet to the bullet, shifted towards the muzzle at first.
      const sp = Math.hypot(b.vx, b.vy, b.vz) || 1, len = Math.min(t.dist, Math.max(2.2, Math.min(9, sp * 0.028)));
      const k1 = Math.max(0, 1 - t.dist / 14), k0 = Math.max(0, 1 - Math.max(0, t.dist - len) / 14);
      const hx = b.x + t.ox * k1, hy = b.y + t.oy * k1, hz = b.z + t.oz * k1;
      const bx = b.x - (b.vx / sp) * len + t.ox * k0, by = b.y - (b.vy / sp) * len + t.oy * k0, bz = b.z - (b.vz / sp) * len + t.oz * k0;
      A.set(hx - bx, hy - by, hz - bz);
      const L = A.length();
      if (L < 0.05 || (!t.on && d0 === t.dist)) { this.tracerMesh.setMatrixAt(i, ZERO); continue; }
      P.set((hx + bx) / 2, (hy + by) / 2, (hz + bz) / 2);
      const wd = (t.few ? 0.016 : 0.024) + P.distanceTo(cam) * 0.0011;
      this.tracerMesh.setMatrixAt(i, M.compose(P, Q.setFromUnitVectors(Z, A.divideScalar(L)), S.set(wd, wd, L)));
    }
    for (let i = 0; i < MAX_TRACERS; i++) if (!this.tracers[i].on && this.done[i]) this.tracerMesh.setMatrixAt(i, ZERO);
    for (let i = 0; i < MAX_TRACERS; i++) this.done[i] = this.tracers[i].on ? 0 : 1; // the final streak stays for one frame
    if (any || this.wasAny) this.tracerMesh.instanceMatrix.needsUpdate = true;
    this.wasAny = any;
  }
  private done = new Uint8Array(MAX_TRACERS).fill(1); private wasAny = false;

  explosion(p: V3, cam: THREE.Vector3) {
    const n = 11;
    this.puffs.add(p.x, p.y + 0.4, p.z, 0, 1, 0, 1.7, 0.34, "#fff3b0");
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + Math.random(), e = rand(0.1, 0.9), s = rand(6, 11);
      this.puffs.add(p.x + Math.cos(a) * 0.5, p.y + 0.4 + e * 0.6, p.z + Math.sin(a) * 0.5, Math.cos(a) * s * (1 - e * 0.5), e * s, Math.sin(a) * s * (1 - e * 0.5), rand(0.6, 1.15), rand(0.36, 0.6), i % 3 === 0 ? "#ff5a2a" : i % 3 === 1 ? "#ff9a2e" : "#ffd24a");
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * 6.283, s = rand(4, 9);
      this.puffs.add(p.x + Math.cos(a), p.y + rand(0.3, 1), p.z + Math.sin(a), Math.cos(a) * s, rand(1, 5), Math.sin(a) * s, rand(0.45, 0.9), rand(0.7, 1.25), i % 3 ? "#f2f7ff" : "#c5d3ee", rand(0.05, 0.16));
    }
    const floor = p.y > 0.8 ? -9 : 0.02;
    this.chunks.burst(p, { x: 0, y: 0.9, z: 0 }, 36, 11, 0.2, 1.1, "#ffffff", 14, floor);
    this.sparks.burst(p, { x: 0, y: 0.6, z: 0 }, 26, 15, 0.09, 0.55, "#ffc24a", 9, floor);
    const r = this.rings.reduce((a, b) => (b.t > a.t ? b : a));
    r.t = 0; r.r = 6.5; r.m.visible = true; r.m.position.set(p.x, p.y + 0.12, p.z);
    this.boomLight.position.set(p.x, p.y + 1.4, p.z); this.boomLight.intensity = 60;
    this.shake = Math.min(1.4, this.shake + 1.3 / (1 + (cam.distanceTo(A.set(p.x, p.y, p.z)) / 7) ** 2));
  }

  number(p: V3, dmg: number, head: boolean) {
    const n = this.nums[this.nextNum]; this.nextNum = (this.nextNum + 1) % NUMS;
    const c = n.c, s = String(Math.max(1, Math.round(dmg)));
    c.clearRect(0, 0, 160, 96); c.font = `900 ${head ? 72 : 58}px system-ui, 'Segoe UI', sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
    c.lineWidth = 13; c.strokeStyle = INK; c.strokeText(s, 80, 50); c.fillStyle = head ? "#ffd23c" : "#ffffff"; c.fillText(s, 80, 50);
    n.tex.needsUpdate = true; n.t = 0; n.vx = rand(-0.5, 0.5); n.x = p.x; n.y = p.y + 0.35; n.z = p.z; n.head = head; n.s.visible = true;
  }

  update(dt: number, chars: CharView[], cam: THREE.Vector3) {
    this.flyTracers(Math.min(dt, 0.05), chars, cam);
    this.chunks.update(dt); this.sparks.update(dt); this.puffs.update(dt);
    for (const f of this.flashes) if (f.s.visible && (f.t -= dt) <= 0) f.s.visible = false;
    for (const r of this.rings) if (r.t < 1) {
      r.t = Math.min(1, r.t + dt * 2.4);
      const s = r.r * (1 - (1 - r.t) ** 3); r.m.scale.setScalar(Math.max(0.01, s)); r.mat.opacity = (1 - r.t) * 0.9; r.m.visible = r.t < 1;
    }
    this.light.intensity *= Math.exp(-dt * 34); this.boomLight.intensity *= Math.exp(-dt * 9); this.shake *= Math.exp(-dt * 5.5);
    for (const n of this.nums) if (n.t < 1) {
      n.t += dt * 1.35;
      if (n.t >= 1) { n.s.visible = false; continue; }
      const d = Math.max(3, cam.distanceTo(P.set(n.x, n.y, n.z))), pop = 1 + 0.6 * Math.max(0, 1 - n.t * 7), k = d * 0.062 * pop * (n.head ? 1.15 : 1);
      n.s.position.set(n.x + n.vx * n.t * d * 0.05, n.y + (1 - (1 - n.t) ** 2) * d * 0.075, n.z);
      n.s.scale.set(k * 1.667, k, 1); n.s.material.opacity = Math.min(1, (1 - n.t) * 3);
    }
  }
  setBudget(b: number) { this.chunks.budget = b; this.sparks.budget = b; }
  clear() {
    this.chunks.clear(); this.sparks.clear(); this.puffs.clear(); this.shake = 0; this.light.intensity = this.boomLight.intensity = 0;
    for (let i = 0; i < MAX_TRACERS; i++) { this.tracers[i].on = false; this.tracerMesh.setMatrixAt(i, ZERO); }
    for (let i = 0; i < MAX_MARKS; i++) this.marks.setMatrixAt(i, ZERO);
    this.tracerMesh.instanceMatrix.needsUpdate = this.marks.instanceMatrix.needsUpdate = true;
    for (const r of this.rings) { r.t = 1; r.m.visible = false; }
    for (const n of this.nums) { n.t = 1; n.s.visible = false; }
    for (const f of this.flashes) { f.t = 0; f.s.visible = false; }
  }
  dispose() { for (const j of this.junk) j.dispose(); this.light.dispose(); this.boomLight.dispose(); }
}

/** A lumpy cloud of roughly unit radius made of overlapping spheres. */
function cloudGeometry(): THREE.BufferGeometry {
  const lobes = [[0, 0, 0, 0.78], [0.5, 0.12, 0.2, 0.5], [-0.42, 0.2, 0.32, 0.52], [0.05, 0.52, -0.1, 0.5], [-0.2, -0.2, -0.52, 0.48], [0.3, -0.35, 0.42, 0.42], [0.35, 0.2, -0.45, 0.44]];
  return merge(lobes.map(([x, y, z, r]) => { const g = new THREE.IcosahedronGeometry(r, 2); g.deleteAttribute("uv"); return g.translate(x, y, z); }));
}

/** Cartoon muzzle flash: a white-hot star with a tinted rim. */
export const starTexture = () => canvasTex(128, 128, (c) => {
  const star = (R: number, r: number, n: number) => { c.beginPath(); for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * 6.2832, q = i % 2 ? r : R * (i % 4 ? 0.75 : 1); c.lineTo(64 + Math.cos(a) * q, 64 + Math.sin(a) * q); } c.closePath(); c.fill(); };
  c.fillStyle = "rgba(255,255,255,0.75)"; star(62, 24, 8); c.fillStyle = "#ffffff"; star(42, 18, 8);
}, 1, false);
