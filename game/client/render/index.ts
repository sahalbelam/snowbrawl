import * as THREE from "three";
import type { Shot } from "../../shared/player";
import type { GameEvent, V3 } from "../../shared/types";
import { WEAPONS } from "../../shared/weapons";
import { SimWorld } from "../../shared/world";
import type { FrameView, IRenderer, Settings } from "../contract";
import type { MapId } from "../../shared/map";
import { MAPS } from "../../shared/maps";
import { Arena } from "./arena";
import { THEMES } from "./themes";
import { Characters } from "./characters";
import { Effects } from "./effects";
import { Corpses, Props } from "./props";
import { ViewModel } from "./viewmodel";

const PHYS_DT = 1 / 60;

/** Requires initPhysics() to have been awaited. */
export class GameRenderer implements IRenderer {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(75, 1, 0.06, 700);
  private sim = new SimWorld(MAPS.frost); // visual only: debris, tracers, copies of the props
  private arena: Arena; private dust = "#ffffff"; private quality: Settings["quality"]; private chars = new Characters(); private props: Props; private fx: Effects; private corpses: Corpses; private vm = new ViewModel();
  private size: ResizeObserver;
  private acc = 0; private fov = 75; private maxRatio = 2; private dip = 0; private dipV = 0;

  constructor(private canvas: HTMLCanvasElement, settings: Settings) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.gl.shadowMap.enabled = true; this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.autoClear = false;
    this.gl.info.autoReset = false;
    this.sim.world.timestep = PHYS_DT;
    this.scene.background = null;
    this.scene.fog = new THREE.Fog("#ffffff", 45, 260);
    this.quality = settings.quality;
    this.arena = this.buildArena("frost");
    this.camera.rotation.order = "YXZ";
    this.props = new Props(this.sim); this.fx = new Effects(this.sim); this.corpses = new Corpses(this.sim, this.chars.assets, this.fx);
    this.scene.add(this.chars.root, this.props.root, this.fx.root, this.corpses.root);
    this.chars.onRise = (x, y, z, s) => {
      this.fx.chunks.burst({ x, y: y + 0.05, z }, { x: 0, y: 1, z: 0 }, 18, 4.5, 0.16 * s, 0.9, this.dust);
      for (let i = 0; i < 6; i++) this.fx.puffs.add(x + Math.cos(i) * 0.6 * s, y + 0.1, z + Math.sin(i) * 0.6 * s, Math.cos(i) * 1.5, 0.6, Math.sin(i) * 1.5, 0.4 * s, 0.8, this.dust, i * 0.05);
    };
    this.applySettings(settings);
    this.size = new ResizeObserver(() => this.resize());
    this.size.observe(canvas);
    this.resize();
    // Compile everything now instead of hitching on the first shot.
    this.gl.compile(this.scene, this.camera); this.gl.compile(this.vm.scene, this.vm.camera);
  }
  private buildArena(id: MapId): Arena {
    const t = THEMES[id], fog = this.scene.fog as THREE.Fog, a = new Arena(MAPS[id], t, this.sim);
    fog.color.set(t.fog.color); fog.near = t.fog.near; fog.far = t.fog.far;
    this.dust = t.dust; this.vm.setTheme(t);
    a.quality(this.quality);
    this.scene.add(a.root);
    return a;
  }
  setMap(id: MapId) {
    if (MAPS[id] === this.sim.map) return;
    this.reset(); // bodies must leave the old world before it goes
    this.arena.root.removeFromParent(); this.arena.dispose();
    this.sim.free();
    this.sim = new SimWorld(MAPS[id]); this.sim.world.timestep = PHYS_DT; this.acc = 0;
    this.props.sim = this.fx.sim = this.corpses.sim = this.sim;
    this.arena = this.buildArena(id);
    this.gl.compile(this.scene, this.camera);
  }
  applySettings(s: Settings) {
    this.quality = s.quality;
    this.fov = s.fov; this.maxRatio = s.quality === "low" ? 0.75 : s.quality === "medium" ? 1 : 2;
    this.arena.quality(s.quality);
    this.fx.setBudget(s.quality === "low" ? 0.45 : s.quality === "medium" ? 0.75 : 1);
    this.resize();
  }
  private resize() {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight;
    const dpr = window.devicePixelRatio || 1;
    this.gl.setPixelRatio(this.maxRatio < 1 ? dpr * this.maxRatio : Math.min(dpr, this.maxRatio));
    this.gl.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h); this.camera.updateProjectionMatrix();
  }

  frame(v: FrameView) {
    const dt = Math.min(v.dt, 0.1), cam = this.camera, c = v.cam;

    // Physics for debris
    this.props.update(v.props);
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= PHYS_DT) { this.sim.world.step(); this.corpses.stepped(); this.acc -= PHYS_DT; }

    // Camera: shake and landing dip never touch the simulation, only the picture.
    const n = Math.ceil(dt / 0.008), h = dt / Math.max(1, n);
    for (let i = 0; i < n; i++) { this.dipV += (-190 * this.dip - 20 * this.dipV) * h; this.dip += this.dipV * h; }
    const sh = this.fx.shake * this.fx.shake * 0.05, t = v.time * 34;
    cam.position.set(c.x, c.y + (v.me ? this.dip : 0), c.z);
    cam.rotation.set(c.pitch + sh * Math.sin(t * 1.13), c.yaw + sh * Math.sin(t * 0.97 + 2), c.roll + sh * 1.4 * Math.sin(t * 1.31 + 4));
    const f = this.fov * (v.me ? 1 + (WEAPONS[v.me.weapon].aimFov - 1) * v.me.aim : 1);
    if (Math.abs(f - cam.fov) > 1e-3) { cam.fov = f; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();

    this.chars.update(v.chars, dt, v.time, cam.position);
    this.corpses.update(dt, this.acc / PHYS_DT);
    this.fx.update(dt, v.chars, cam.position);
    const pr = this.gl.getPixelRatio();
    this.arena.update(dt, v.time, cam.position, v.pickups, this.canvas.clientHeight * pr, Math.tan((cam.fov * Math.PI) / 360));
    const gun = this.vm.update(v, cam);

    this.gl.info.reset();
    this.gl.clear();
    this.gl.render(this.scene, cam);
    if (gun) { this.gl.clearDepth(); this.gl.render(this.vm.scene, this.vm.camera); }
  }

  shot(s: Shot, own: boolean, shooterId: number) {
    if (own) { this.vm.muzzle(s.w, this.camera, MZ); this.vm.shot(s.w); }
    else if (!this.chars.shoot(shooterId, s.w, MZ)) MZ.set(s.o.x, s.o.y - 0.3, s.o.z).addScaledVector(DIR.set(s.dirs[0].x, s.dirs[0].y, s.dirs[0].z), 0.8);
    this.fx.shot(s, MZ, shooterId, own);
  }
  explosion(p: V3) { this.fx.explosion(p, this.camera.position); }
  death(e: Extract<GameEvent, { k: "death" }>, color: string) { this.chars.hide(e.id); this.corpses.spawn(e, color); }
  splat(p: V3) {
    this.fx.chunks.burst(p, { x: 0, y: 0.6, z: 0 }, 18, 5, 0.13, 0.7, "#c9fff5", 14, p.y < 0.5 ? 0.02 : -9);
    for (let i = 0; i < 5; i++) this.fx.puffs.add(p.x, p.y + 0.1, p.z, Math.cos(i * 1.3) * 3, 1, Math.sin(i * 1.3) * 3, 0.35, 0.45, i % 2 ? "#ffffff" : "#9ff0e4");
  }
  swing(id: number) { this.chars.swing(id); }
  landed(speed: number) { this.dipV -= Math.min(2.6, speed * 0.17); this.vm.landed(speed); }
  hitPuff(p: V3, head: boolean, dmg: number) {
    this.fx.chunks.burst(p, UP, head ? 12 : 5, head ? 5 : 3.2, 0.09, 0.5, head ? "#ffe27a" : "#ffffff", 14, -9);
    this.fx.puffs.add(p.x, p.y, p.z, 0, 0.8, 0, head ? 0.3 : 0.2, 0.28, "#ffffff");
    this.fx.number(p, dmg, head);
  }
  /** Draw calls and triangles of the last frame (debug overlay). */
  get stats() { return { calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles }; }
  reset() { this.chars.reset(); this.props.reset(); this.corpses.reset(); this.fx.clear(); this.dip = this.dipV = 0; }
  dispose() {
    this.size.disconnect(); this.reset();
    this.arena.dispose(); this.chars.dispose(); this.props.dispose(); this.fx.dispose(); this.vm.dispose();
    this.gl.dispose(); this.sim.free();
  }
}
const MZ = new THREE.Vector3(), DIR = new THREE.Vector3(), UP = { x: 0, y: 1, z: 0 };
