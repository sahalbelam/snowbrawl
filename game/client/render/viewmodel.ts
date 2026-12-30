// First-person weapon: its own scene and camera, drawn over the world after clearing depth.
import * as THREE from "three";
import { WEAPONS } from "../../shared/weapons";
import type { FrameView } from "../contract";
import type { Theme } from "./theme";
import { starTexture } from "./effects";
import { INK, modelGroup, outlineMaterial, toon } from "./toon";
import { WEAPON_FLASH, weaponModels } from "./weaponModels";

const FOV = 60;
const HIP = [[0.2, -0.2, -0.5], [0.2, -0.215, -0.46], [0.21, -0.27, -0.52], [0.2, -0.19, -0.52]];
const KICK = [[0.035, 0.05], [0.12, 0.28], [0.14, 0.22], [0.045, 0.17]]; // back (m), up (rad)
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class ViewModel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 10);
  private rig = new THREE.Group();
  private guns: { g: THREE.Group; mag: THREE.Group }[] = [];
  private sun = new THREE.DirectionalLight("#fff1d6", 2.0); private hemi = new THREE.HemisphereLight("#e6f2ff", "#a7b6ea", 1.55);
  private sunDir = new THREE.Vector3(0, 1, 0);
  private solid = toon({ vertexColors: true }); private ink = outlineMaterial(INK, 1.15, false); private glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  private flash: THREE.Sprite; private flashT = 0;
  private sx = 0; private sy = 0; private back = 0; private backV = 0; private up = 0; private upV = 0; private dip = 0; private dipV = 0;
  private phase = 0; private move = 0; private spr = 0; private air = 0; private shown = -1; private draw = 0;
  constructor() {
    this.scene.add(this.sun, this.sun.target, this.hemi, this.rig);
    for (const w of weaponModels()) {
      const g = modelGroup(w.body, this.solid, this.ink, this.glow, false), mag = modelGroup(w.mag, this.solid, this.ink, this.glow, false);
      mag.position.copy(w.magPos); g.add(mag); g.visible = false; this.rig.add(g); this.guns.push({ g, mag });
      g.traverse((o) => { o.frustumCulled = false; });
    }
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTexture(), transparent: true, depthWrite: false, depthTest: false }));
    this.flash.visible = false; this.flash.renderOrder = 5;
    this.rig.add(this.flash);
    this.rig.rotation.order = "YXZ";
  }
  shot(w: number) { this.backV += KICK[w][0] * 38; this.upV += KICK[w][1] * 30; this.flashT = 0.05; this.flash.material.rotation = Math.random() * 6; this.flash.material.color.set(WEAPON_FLASH[w]); this.flash.scale.setScalar([0.2, 0.36, 0.3, 0.2][w]); this.flash.position.copy(weaponModels()[w].muzzle); }
  setTheme(t: Theme) {
    this.sunDir.copy(t.light.dir);
    this.sun.color.set(t.light.color); this.sun.intensity = t.gun.sun;
    this.hemi.color.set(t.light.sky); this.hemi.groundColor.set(t.light.ground); this.hemi.intensity = t.gun.hemi;
  }
  landed(speed: number) { this.dipV -= Math.min(1.6, speed * 0.13); }

  update(v: FrameView, camera: THREE.PerspectiveCamera): boolean {
    const me = v.me;
    if (!me) { this.shown = -1; return false; }
    const { dt } = v, w = me.weapon, model = weaponModels()[w];
    if (this.shown !== w) { this.shown = w; this.draw = 1; this.back = this.backV = this.up = this.upV = 0; this.flashT = 0; for (let i = 0; i < this.guns.length; i++) this.guns[i].g.visible = i === w; }
    // Damped springs, substepped so that a slow frame cannot blow them up
    const n = Math.ceil(dt / 0.008), h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) {
      this.backV += (-420 * this.back - 30 * this.backV) * h; this.back += this.backV * h;
      this.upV += (-300 * this.up - 24 * this.upV) * h; this.up += this.upV * h;
      this.dipV += (-170 * this.dip - 17 * this.dipV) * h; this.dip += this.dipV * h;
    }
    const e = 1 - Math.exp(-dt * 11), clamp = (x: number, m: number) => Math.max(-m, Math.min(m, x));
    const rate = Math.max(dt, 1e-3);
    this.sx += (clamp((me.lookDx / rate) * 0.011, 0.085) - this.sx) * e; this.sy += (clamp((me.lookDy / rate) * 0.011, 0.07) - this.sy) * e;
    this.move += ((me.grounded ? Math.min(1, me.speed / 6.4) : 0) - this.move) * e; this.spr += ((me.sprint && me.speed > 4 ? 1 : 0) - this.spr) * e;
    this.air += (clamp(me.vy * 0.006, 0.05) * (me.grounded ? 0 : 1) - this.air) * e;
    this.phase += dt * (3 + me.speed * 0.95);
    this.draw = Math.max(me.switching, this.draw - dt * 4);

    const a = me.aim * me.aim * (3 - 2 * me.aim), hip = HIP[w], k = 1 - a * 0.92;
    const R = me.reload, dipR = R > 0 ? smooth(0, 0.14, R) * (1 - smooth(0.84, 1, R)) : 0;
    const bobX = Math.sin(this.phase) * 0.011 * this.move * k * (1 + this.spr), bobY = -Math.abs(Math.cos(this.phase)) * 0.013 * this.move * k * (1 + this.spr) + Math.sin(v.time * 1.7) * 0.0025 * k;
    const s = this.rig;
    s.position.set(hip[0] * (1 - a) + bobX - this.sx * 0.35 * k, hip[1] * (1 - a) - model.sightY * a + bobY + this.dip * 0.09 - this.sy * 0.25 * k - this.air * k - this.draw * 0.26 - dipR * 0.05 - this.spr * 0.03,
      hip[2] * (1 - a) + (-0.42 + model.aimZ) * a + Math.max(-0.02, this.back) + this.spr * 0.05);
    s.rotation.set(this.up * (1 - a * 0.65) + this.sy * 0.9 * k - this.draw * 0.9 + dipR * 0.32 - this.spr * 0.3 + this.dip * 0.12, this.sx * 0.9 * k + 0.035 * (1 - a) + this.spr * 0.42 - dipR * 0.22, -this.sx * 0.7 * k - dipR * 0.5 + bobX * 1.4);
    // Magazine drops, a fresh one slides in. The shotgun feeds three shells instead.
    const mag = this.guns[w].mag;
    if (w === 1) {
      const c = R > 0.14 && R < 0.84 ? ((R - 0.14) / 0.7) * 3 : 0, f = c % 1, on = c > 0 ? Math.sin(f * Math.PI) : 0;
      mag.position.copy(model.magPos); mag.position.x += on * 0.05; mag.position.y -= on * 0.05; s.position.y += on * 0.012; s.rotation.z += on * 0.06;
    } else {
      const out = R > 0 ? smooth(0.12, 0.34, R) * (1 - smooth(0.5, 0.68, R)) : 0, clack = R > 0.68 && R < 0.8 ? Math.sin(((R - 0.68) / 0.12) * Math.PI) : 0;
      mag.position.copy(model.magPos); mag.position.y -= out * 0.32; mag.rotation.x = out * 0.5; s.position.y += clack * 0.02; s.rotation.x += clack * 0.07;
    }
    this.flashT -= dt; this.flash.visible = this.flashT > 0;
    // The same sun as outside, seen from the camera
    this.sun.position.copy(this.sunDir).applyQuaternion(TQ.copy(camera.quaternion).invert());
    this.hemi.position.set(0, 1, 0).applyQuaternion(TQ);
    this.camera.aspect = camera.aspect; this.camera.updateProjectionMatrix();
    return !(WEAPONS[w].scope && me.aim > 0.9);
  }
  /** Where the muzzle appears on screen, as a point in the world. */
  muzzle(w: number, camera: THREE.PerspectiveCamera, out: THREE.Vector3): THREE.Vector3 {
    this.rig.updateMatrixWorld(true);
    out.copy(weaponModels()[w].muzzle).applyMatrix4(this.rig.matrixWorld);
    const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((FOV * Math.PI) / 360);
    out.x *= k; out.y *= k;
    return out.applyQuaternion(camera.quaternion).add(camera.position);
  }
  dispose() { this.solid.dispose(); this.ink.dispose(); this.glow.dispose(); this.flash.material.map?.dispose(); this.flash.material.dispose(); }
}
const TQ = new THREE.Quaternion();
