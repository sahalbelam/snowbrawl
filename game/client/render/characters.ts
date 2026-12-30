// Snowmen: a small sphere on a big sphere, sized exactly like the hitbox.
import * as THREE from "three";
import { BODY_R, BODY_Y, HEAD_R, HEAD_Y } from "../../shared/constants";
import { CF, KINDS } from "../../shared/types";
import { rng } from "../../shared/weapons";
import type { CharView } from "../contract";
import { INK, ModelBuilder, bodyTex, canvasTex, modelGroup, outlineMaterial, toon, type BuiltModel } from "./toon";
import { weaponModels } from "./weaponModels";

export const KIND_COLORS: Record<number, { base: string; mark: string; spike: string; ink: string }> = {
  1: { base: "#8fdc7c", mark: "#2f8a4e", spike: "#d2ffc0", ink: "#123d2c" },
  2: { base: "#ffb14a", mark: "#c2482a", spike: "#ffe6a3", ink: "#54200f" },
  3: { base: "#a07be8", mark: "#4a2a9c", spike: "#e2ccff", ink: "#23104f" },
  4: { base: "#46cfc6", mark: "#0f6f86", spike: "#c4fff4", ink: "#0b3344" },
};
const RISE_TIME = 1;
const UP = new THREE.Vector3(0, 1, 0);

export interface Skin { body: THREE.Material; head: THREE.Material; hull: THREE.Material; neck: BuiltModel; color: string }

/** Shared geometry and cached materials; also used for the corpses. */
export class CharAssets {
  readonly bodyGeo = new THREE.SphereGeometry(BODY_R, 32, 20);
  readonly headGeo = new THREE.SphereGeometry(HEAD_R, 24, 16);
  readonly solid = toon({ vertexColors: true });
  readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  readonly ink = outlineMaterial(INK, 1);
  private skins = new Map<string, Skin>();

  skin(kind: number, color: string): Skin {
    const key = kind ? "k" + kind : color;
    let s = this.skins.get(key);
    if (s) return s;
    if (kind === 0) {
      const c = new THREE.Color(color), pale = new THREE.Color("#ffffff").lerp(c, 0.13), mark = new THREE.Color("#ffffff").lerp(c, 0.7);
      s = {
        body: toon({ map: bodyTex("#" + pale.getHexString(), "#" + mark.getHexString(), false, 3) }), head: toon({ color: "#ffffff" }),
        hull: outlineMaterial(c.clone().multiplyScalar(0.16), 1.25), neck: this.scarf(color), color,
      };
    } else {
      const k = KIND_COLORS[kind] ?? KIND_COLORS[1], map = bodyTex(k.base, k.mark, true, 20 + kind);
      s = { body: toon({ map, emissive: k.base, emissiveIntensity: 0.1 }), head: toon({ color: k.base, emissive: k.base, emissiveIntensity: 0.1 }), hull: outlineMaterial(k.ink, 1.35), neck: this.spikes(kind, k.spike, k.mark), color: k.base };
    }
    this.skins.set(key, s);
    return s;
  }
  /** Ring round the neck with two short tails behind. Origin = centre of the head. */
  private scarf(color: string): BuiltModel {
    const c = new THREE.Color(color), d = c.clone().multiplyScalar(0.6), y = 1.2 - HEAD_Y;
    return new ModelBuilder().add(new THREE.TorusGeometry(0.235, 0.078, 12, 28).rotateX(Math.PI / 2), c, 0, y, 0)
      .add(new THREE.BoxGeometry(0.12, 0.34, 0.05), c, 0.07, y - 0.1, 0.36, -0.62, 0, 0.12).add(new THREE.BoxGeometry(0.11, 0.26, 0.045), d, -0.07, y - 0.06, 0.37, -0.7, 0, -0.2)
      .add(new THREE.BoxGeometry(0.124, 0.05, 0.054), d, 0.095, y - 0.2, 0.435, -0.62, 0, 0.12).build();
  }
  /** Ice shards growing round the neck and out of the head. Origin = centre of the head. */
  private spikes(kind: number, color: string, dark: string): BuiltModel {
    const b = new ModelBuilder(), r = rng(kind * 31), q = new THREE.Quaternion(), e = new THREE.Euler();
    const shard = (dir: THREE.Vector3, at: THREE.Vector3, len: number, w: number, c: string) => {
      e.setFromQuaternion(q.setFromUnitVectors(UP, dir));
      b.add(new THREE.ConeGeometry(w, len, 5), c, at.x, at.y, at.z, e.x, e.y, e.z);
    };
    const n = kind === 3 ? 9 : kind === 2 ? 6 : 7, big = kind === 3 ? 1.25 : 1;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.3, d = new THREE.Vector3(Math.sin(a), 0.55 + r() * 0.5, Math.cos(a)).normalize(), l = (0.24 + r() * 0.16) * big;
      shard(d, new THREE.Vector3(Math.sin(a) * 0.27, 1.17 - HEAD_Y, Math.cos(a) * 0.27).addScaledVector(d, l * 0.35), l, 0.075 * big, i % 3 ? color : dark);
    }
    // Irregular crystal clusters, deliberately not ear- or horn-like.
    const heads = kind === 2 ? [[0, 0.75, 0.65, 0.4], [0, 1, 0.1, 0.34], [0, 0.2, 1, 0.34]]
      : kind === 3 ? [0, 1, 2, 3, 4, 5].map((i) => [Math.sin(i * 1.047) * 0.75, 0.8, Math.cos(i * 1.047) * 0.75, i % 2 ? 0.24 : 0.36]).concat([[0, 1, 0, 0.44]])
        : kind === 4 ? [[0, 1, 0, 0.42], [0.5, 0.8, 0.4, 0.2], [-0.4, 0.9, 0.5, 0.18]] : [[0.05, 1, 0.05, 0.34], [0.5, 1, -0.35, 0.17], [-0.35, 0.9, 0.5, 0.22], [0.45, 0.6, 0.6, 0.15], [-0.6, 0.7, -0.25, 0.13]];
    for (const [x, y, z, l] of heads) {
      const d = new THREE.Vector3(x, y, z).normalize();
      shard(d, d.clone().multiplyScalar(HEAD_R - 0.03 + l * 0.42), l, 0.075, color);
    }
    return b.build();
  }
  dispose() {
    for (const s of this.skins.values()) {
      for (const m of [s.body, s.head, s.hull]) { (m as THREE.MeshToonMaterial).map?.dispose(); m.dispose(); }
      s.neck.solid.dispose(); s.neck.hull?.dispose();
    }
    this.bodyGeo.dispose(); this.headGeo.dispose(); this.solid.dispose(); this.glow.dispose(); this.ink.dispose();
  }
}

class Char {
  readonly root = new THREE.Group(); // feet, scaled
  private body: THREE.Mesh; private head = new THREE.Group();
  private guns: THREE.Group[] = []; private gun = new THREE.Group();
  private bubble: THREE.Mesh | null = null; private bar: { bg: THREE.Sprite; fill: THREE.Sprite } | null = null; private label: THREE.Sprite | null = null;
  private roll = new THREE.Quaternion();
  private px = 0; private pz = 0; private fresh = true;
  private lx = 0; private lz = 0; private squash = 0; private wasGround = true; private phase = 0; private spin = 0;
  private attack = 0; private kick = 0; private hpShown = 1;
  born: number; swingT = 0; seen = 0; labelKey = "";
  readonly view = { x: 0, y: 0, z: 0 };
  constructor(readonly id: number, readonly kind: number, readonly color: string, private m: Characters, now: number, rising: boolean) {
    const a = m.assets, s = a.skin(kind, color);
    this.born = rising ? now : now - 10;
    this.body = new THREE.Mesh(a.bodyGeo, s.body);
    this.body.castShadow = this.body.receiveShadow = true;
    const head = new THREE.Mesh(a.headGeo, s.head);
    head.castShadow = head.receiveShadow = true;
    this.body.add(new THREE.Mesh(a.bodyGeo, s.hull));
    this.head.add(head, new THREE.Mesh(a.headGeo, s.hull), modelGroup(s.neck, a.solid, s.hull, a.glow));
    this.root.add(this.body, this.head);
    if (kind === 0) {
      for (const w of weaponModels()) {
        const g = modelGroup(w.body, a.solid, a.ink, a.glow), mag = modelGroup(w.mag, a.solid, a.ink, a.glow);
        mag.position.copy(w.magPos); g.add(mag); g.scale.setScalar(1.35); g.visible = false;
        this.guns.push(g); this.gun.add(g);
      }
      this.gun.rotation.order = "YXZ";
      this.root.add(this.gun);
    }
  }
  shoot() { this.kick = 1; }
  muzzle(out: THREE.Vector3, weapon: number): THREE.Vector3 {
    this.gun.updateWorldMatrix(true, false);
    return out.copy(weaponModels()[weapon].muzzle).multiplyScalar(1.35).applyMatrix4(this.gun.matrixWorld);
  }
  update(v: CharView, dt: number, now: number, cam: THREE.Vector3) {
    const k = KINDS[v.kind], sc = k.scale;
    this.view.x = v.x; this.view.y = v.y; this.view.z = v.z;
    if (this.fresh) { this.px = v.x; this.pz = v.z; this.fresh = false; }
    // Roll without slipping: angular velocity = up x velocity / radius.
    const dx = v.x - this.px, dz = v.z - this.pz, d = Math.hypot(dx, dz), r = BODY_R * sc;
    this.px = v.x; this.pz = v.z;
    if (d > 1e-5 && d < 2) { this.roll.premultiply(TMP_Q.setFromAxisAngle(TMP_V.set(dz / d, 0, -dx / d), d / r)).normalize(); }
    this.phase += d / r;
    const speed = Math.min(12, d / Math.max(dt, 1e-3)), ground = !!(v.flags & CF.Grounded);
    const rise = Math.min(1, (now - this.born) / RISE_TIME), up = 1 - (1 - rise) ** 3;
    this.root.position.set(v.x, v.y - (1 - up) * 1.9 * sc, v.z);
    if (rise < 1) this.root.position.x += Math.sin(now * 45) * 0.02;

    // Head: leans with the motion, bounces, squashes on landing.
    const e = Math.min(1, dt * 9), sp = d > 1e-5 ? speed / d : 0;
    this.lx += (dx * sp * 0.007 - this.lx) * e; this.lz += (dz * sp * 0.007 - this.lz) * e;
    if (ground && !this.wasGround) this.squash = 1;
    this.wasGround = ground;
    this.squash *= Math.exp(-dt * 9);
    if (v.flags & CF.Attacking) this.attack = Math.min(1, this.attack + dt * 5); else this.attack = Math.max(0, this.attack - dt * 6);
    this.swingT = Math.max(0, this.swingT - dt * 3.2);
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const lunge = Math.sin(Math.min(1, this.swingT) * Math.PI) * 0.4 - this.attack * 0.13; // wind up, then snap forward
    const bob = ground ? Math.abs(Math.sin(this.phase * 1.0)) * Math.min(1, speed / 6) * 0.028 : 0.02;
    const sq = 1 - 0.13 * this.squash;
    this.root.scale.set(sc * (1 + 0.06 * this.squash), sc * sq, sc * (1 + 0.06 * this.squash));
    this.body.position.set(fx * lunge * 0.7, BODY_Y, fz * lunge * 0.7);
    this.body.quaternion.copy(this.roll);
    this.head.position.set(this.lx + fx * lunge, HEAD_Y + bob - 0.05 * this.squash - Math.abs(lunge) * 0.12, this.lz + fz * lunge);
    this.head.rotation.set(0, v.yaw, 0);
    TMP_Q.setFromAxisAngle(TMP_V.set(this.lz * 2.4 + fz * lunge * 1.1, 0, -this.lx * 2.4 - fx * lunge * 1.1).lengthSq() > 1e-9 ? TMP_V2.copy(TMP_V).normalize() : UP, TMP_V.length());
    if (TMP_V.lengthSq() > 1e-9) this.head.quaternion.premultiply(TMP_Q);

    if (this.guns.length) {
      for (let i = 0; i < this.guns.length; i++) this.guns[i].visible = i === v.weapon;
      this.kick *= Math.exp(-dt * 16);
      if (v.flags & CF.Reloading) this.spin += dt * 9; else this.spin += (Math.round(this.spin / 6.2832) * 6.2832 - this.spin) * Math.min(1, dt * 12);
      const cs = Math.cos(v.yaw), sn = Math.sin(v.yaw), ox = 0.76, oz = -0.3 + this.kick * 0.14, sprint = v.flags & CF.Sprinting ? 0.5 : 0;
      this.gun.position.set(ox * cs + oz * sn, 1.0 + Math.sin(now * 2.6 + this.id) * 0.025 + bob, -ox * sn + oz * cs);
      this.gun.rotation.set(v.pitch - sprint + this.kick * 0.12 + this.spin, v.yaw + sprint * 0.5, 0);
    }
    this.extras(v, now, sc, cam, dt);
  }
  private extras(v: CharView, now: number, sc: number, cam: THREE.Vector3, dt: number) {
    const m = this.m;
    if (v.flags & CF.Protected) {
      if (!this.bubble) { this.bubble = new THREE.Mesh(m.bubbleGeo, m.bubbleMat); this.bubble.position.y = 0.88; this.bubble.renderOrder = 3; this.root.add(this.bubble); }
      this.bubble.visible = true;
      this.bubble.scale.setScalar(1 + Math.sin(now * 6) * 0.02);
    } else if (this.bubble) this.bubble.visible = false;
    const top = 1.76 + 0.34, dist = Math.max(1, Math.hypot(v.x - cam.x, v.y - cam.y, v.z - cam.z));
    if (v.kind && v.hp < 0.995) {
      if (!this.bar) {
        this.bar = { bg: new THREE.Sprite(m.barBg), fill: new THREE.Sprite(m.barFill) };
        this.bar.bg.renderOrder = 6; this.bar.fill.renderOrder = 7;
        this.root.add(this.bar.bg, this.bar.fill);
      }
      this.hpShown += (v.hp - this.hpShown) * Math.min(1, dt * 14);
      const f = Math.max(1, dist / 16), W = 0.95 * f, H = 0.12 * f, p = 0.028 * f, w = Math.max(0.001, W * this.hpShown), y = top + 0.16 + H;
      this.bar.bg.position.y = this.bar.fill.position.y = y;
      this.bar.bg.scale.set(W + p * 2, H + p * 2, 1);
      this.bar.fill.scale.set(w, H, 1); this.bar.fill.center.set(W / 2 / w, 0.5);
    }
    if (v.label) {
      const key = v.name + "|" + this.color;
      if (!this.label || this.labelKey !== key) {
        this.label?.removeFromParent();
        this.label = new THREE.Sprite(m.labelMat(v.name, this.color)); this.labelKey = key; this.label.renderOrder = 8;
        this.root.add(this.label);
      }
      this.label.visible = true;
      const f = Math.max(0.75, dist / 11) / sc;
      this.label.scale.set(2 * f, 0.5 * f, 1); this.label.position.y = top + 0.12 * f;
    } else if (this.label) this.label.visible = false;
  }
}
const TMP_Q = new THREE.Quaternion(), TMP_V = new THREE.Vector3(), TMP_V2 = new THREE.Vector3();

export class Characters {
  readonly root = new THREE.Group();
  readonly assets = new CharAssets();
  readonly bubbleGeo = new THREE.SphereGeometry(1.08, 32, 20);
  readonly bubbleMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 } },
    vertexShader: `varying float vF, vY; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vec3 n = normalize(normalMatrix*normal); vF = 1.0 - abs(dot(n, normalize(-mv.xyz))); vY = position.y; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float t; varying float vF, vY; void main(){ float s = smoothstep(0.86,0.9,fract(vY*1.4 - t*0.9)); gl_FragColor = vec4(0.25,0.72,1.0, 0.05 + 0.75*smoothstep(0.45,1.0,vF) + 0.22*s); }`,
  });
  readonly barBg = new THREE.SpriteMaterial({ color: INK, depthWrite: false, transparent: true });
  readonly barFill = new THREE.SpriteMaterial({ color: "#ff4f5e", depthWrite: false, transparent: true });
  private labels = new Map<string, THREE.SpriteMaterial>();
  private map = new Map<number, Char>();
  private hidden = new Map<number, number>();
  private frame = 0; private now = 0;
  onRise: (x: number, y: number, z: number, scale: number) => void = () => {};

  labelMat(name: string, color: string): THREE.SpriteMaterial {
    const key = name + "|" + color;
    let m = this.labels.get(key);
    if (!m) {
      const t = canvasTex(512, 128, (c) => {
        c.font = "800 58px system-ui, 'Segoe UI', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.lineJoin = "round";
        c.lineWidth = 14; c.strokeStyle = INK; c.strokeText(name, 256, 64, 480); c.fillStyle = color; c.fillText(name, 256, 64, 480);
      }, 1, false);
      this.labels.set(key, (m = new THREE.SpriteMaterial({ map: t, depthTest: false, depthWrite: false, transparent: true, fog: false })));
    }
    return m;
  }
  update(views: CharView[], dt: number, now: number, cam: THREE.Vector3) {
    this.frame++; this.now = now;
    this.bubbleMat.uniforms.t.value = now;
    for (const v of views) {
      const h = this.hidden.get(v.id);
      if (h !== undefined) { if (now < h) continue; this.hidden.delete(v.id); }
      let c = this.map.get(v.id);
      if (c && (c.kind !== v.kind || (v.kind === 0 && c.color !== v.color))) { c.root.removeFromParent(); this.map.delete(v.id); c = undefined; }
      if (!c) {
        const rising = !!(v.flags & CF.Rising);
        c = new Char(v.id, v.kind, v.color, this, now, rising);
        this.map.set(v.id, c); this.root.add(c.root);
        if (rising) this.onRise(v.x, v.y, v.z, KINDS[v.kind].scale);
      }
      c.seen = this.frame;
      c.update(v, dt, now, cam);
    }
    for (const [id, c] of this.map) if (c.seen !== this.frame) { c.root.removeFromParent(); this.map.delete(id); }
  }
  /** Interpolation still shows a dead character for a few frames; the corpse replaces it at once. */
  hide(id: number) {
    this.hidden.set(id, this.now + 0.25);
    const c = this.map.get(id);
    if (c) { c.root.removeFromParent(); this.map.delete(id); }
  }
  swing(id: number) { const c = this.map.get(id); if (c) c.swingT = 1; }
  shoot(id: number, weapon: number, out: THREE.Vector3): boolean {
    const c = this.map.get(id);
    if (!c || c.kind) return false;
    c.shoot(); c.muzzle(out, weapon);
    return true;
  }
  reset() { for (const c of this.map.values()) c.root.removeFromParent(); this.map.clear(); this.hidden.clear(); }
  dispose() {
    this.reset(); this.assets.dispose(); this.bubbleGeo.dispose(); this.bubbleMat.dispose(); this.barBg.dispose(); this.barFill.dispose();
    for (const m of this.labels.values()) { m.map?.dispose(); m.dispose(); }
  }
}
