// Dynamic props and the remains of defeated snowmen.
import * as THREE from "three";
import { BODY_R, BODY_Y, HEAD_R, HEAD_Y } from "../../shared/constants";
import { KINDS, PropKind, type GameEvent } from "../../shared/types";
import { G, PROPS, RAPIER, groups, type SimWorld } from "../../shared/world";
import type { PropView } from "../contract";
import type { CharAssets } from "./characters";
import type { Effects } from "./effects";
import { INK, ModelBuilder, modelGroup, outlineMaterial, toon, type BuiltModel } from "./toon";

function crate(h: number): BuiltModel {
  const b = new ModelBuilder(), s = h * 2, f = s * 0.15, t = 0.03;
  b.add(new THREE.BoxGeometry(s - t * 2, s - t * 2, s - t * 2), "#c98545", 0, 0, 0, 0, 0, 0, false);
  for (const [rx, ry] of [[0, 0], [0, Math.PI / 2], [0, Math.PI], [0, -Math.PI / 2], [Math.PI / 2, 0], [-Math.PI / 2, 0]]) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0));
    const put = (w: number, hh: number, x: number, y: number, rz: number, c: string, d = t) =>
      b.add(new THREE.BoxGeometry(w, hh, d).rotateZ(rz).translate(x, y, h - t + d / 2 - 0.0005).applyMatrix4(m), c, 0, 0, 0, 0, 0, 0, false);
    put(s, f, 0, h - f / 2, 0, "#f3bd72"); put(s, f, 0, -h + f / 2, 0, "#f3bd72"); put(f, s - f * 2, h - f / 2, 0, 0, "#eab065"); put(f, s - f * 2, -h + f / 2, 0, 0, "#eab065");
    put((s - f * 2) * 1.36, f * 0.85, 0, 0, Math.PI / 4, "#e0a259", t * 0.8);
  }
  const m = b.build();
  m.hull = new ModelBuilder().add(new THREE.BoxGeometry(s, s, s), "#000").build().hull;
  return m;
}
function metalCrate(h: number): BuiltModel {
  const b = new ModelBuilder(), s = h * 2;
  b.add(new THREE.BoxGeometry(s - 0.1, s - 0.1, s - 0.1), "#7488c4", 0, 0, 0, 0, 0, 0, false);
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    const e = h - 0.08;
    b.add(new THREE.BoxGeometry(s, 0.16, 0.16), "#c4d0ee", 0, y * e, x * e, 0, 0, 0, false).add(new THREE.BoxGeometry(0.16, s, 0.16), "#c4d0ee", x * e, 0, y * e, 0, 0, 0, false).add(new THREE.BoxGeometry(0.16, 0.16, s), "#c4d0ee", x * e, y * e, 0, 0, 0, 0, false);
  }
  for (const a of [0, 1, 2, 3]) b.add(new THREE.BoxGeometry(0.62, 0.2, 0.05).translate(0, 0, h - 0.045).rotateY((a * Math.PI) / 2), "#ffb938", 0, 0, 0, 0, 0, 0, false);
  const m = b.build();
  m.hull = new ModelBuilder().add(new THREE.BoxGeometry(s, s, s), "#000").build().hull;
  return m;
}
function barrel(r: number, h: number): BuiltModel {
  const b = new ModelBuilder(), c = (rr: number, l: number) => new THREE.CylinderGeometry(rr, rr, l, 28);
  b.add(c(r - 0.02, h * 2), "#ee3f3f").add(c(r, 0.07), "#a81f35", 0, h * 0.42, 0, 0, 0, 0, false).add(c(r, 0.07), "#a81f35", 0, -h * 0.42, 0, 0, 0, 0, false)
    .add(c(r, 0.06), "#a81f35", 0, h - 0.03, 0).add(c(r, 0.06), "#a81f35", 0, -h + 0.03, 0).add(c(r - 0.05, 0.02), "#ff7a66", 0, h, 0, 0, 0, 0, false).add(c(0.05, 0.05), "#ffd84a", 0.17, h + 0.005, 0, 0, 0, 0, false)
    .add(c(r - 0.012, 0.3), "#ffd23c", 0, 0, 0, 0, 0, 0, false);
  for (let i = 0; i < 8; i++) b.add(new THREE.BoxGeometry(0.075, 0.33, 0.02).rotateZ(0.6).translate(0, 0, r - 0.016).rotateY((i / 8) * 6.2832), "#27264a", 0, 0, 0, 0, 0, 0, false);
  return b.build();
}
function grenade(r: number): BuiltModel {
  return new ModelBuilder().add(new THREE.SphereGeometry(r, 20, 14), "#3d63e8").add(new THREE.TorusGeometry(r, 0.02, 8, 24).rotateX(Math.PI / 2), "#ffcf45")
    .add(new THREE.CylinderGeometry(0.035, 0.045, 0.07, 10), "#ffcf45", 0, r + 0.02, 0).glow(new THREE.SphereGeometry(0.03, 10, 8), "#ff5140", 0, r + 0.07, 0).build();
}

interface PropObj { kind: number; g: THREE.Group; body: RAPIER.RigidBody; seen: number }
export class Props {
  readonly root = new THREE.Group();
  private models = new Map<number, BuiltModel>();
  private solid = toon({ vertexColors: true }); private ink = outlineMaterial(INK, 1); private glow = new THREE.MeshBasicMaterial({ vertexColors: true });
  private map = new Map<number, PropObj>(); private frame = 0;
  constructor(private sim: SimWorld) {
    const d = PROPS;
    this.models.set(PropKind.Crate, crate(d[PropKind.Crate].hx)); this.models.set(PropKind.SmallCrate, crate(d[PropKind.SmallCrate].hx));
    this.models.set(PropKind.MetalCrate, metalCrate(d[PropKind.MetalCrate].hx)); this.models.set(PropKind.Barrel, barrel(d[PropKind.Barrel].hx, d[PropKind.Barrel].hy));
    const ice = d[PropKind.IceBall].hx, ib = new ModelBuilder().add(new THREE.SphereGeometry(ice, 32, 22), "#8fe3fb");
    for (let i = 0; i < 9; i++) { // embedded frost patches show the spin
      const a = i * 2.4, y = 1 - (2 * (i + 0.5)) / 9, q = Math.sqrt(1 - y * y), n = new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q);
      ib.add(new THREE.CircleGeometry(0.1 + (i % 3) * 0.035, 6).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n)).translate(n.x * ice * 0.996, n.y * ice * 0.996, n.z * ice * 0.996), "#e9fcff", 0, 0, 0, 0, 0, 0, false);
    }
    this.models.set(PropKind.IceBall, ib.build());
    this.models.set(PropKind.Grenade, grenade(d[PropKind.Grenade].hx));
    this.models.set(PropKind.Snowball, new ModelBuilder().add(new THREE.IcosahedronGeometry(d[PropKind.Snowball].hx, 1), "#c9fff5").build());
  }
  update(list: PropView[]) {
    this.frame++;
    for (const p of list) {
      let o = this.map.get(p.id);
      if (o && o.kind !== p.kind) { this.drop(p.id, o); o = undefined; }
      if (!o) {
        const m = this.models.get(p.kind);
        if (!m) continue;
        o = { kind: p.kind, g: modelGroup(m, this.solid, this.ink, this.glow), body: this.sim.addProp(p.kind, p, p.q, false), seen: 0 };
        this.map.set(p.id, o); this.root.add(o.g);
      }
      o.seen = this.frame;
      o.g.position.set(p.x, p.y, p.z); o.g.quaternion.set(p.q.x, p.q.y, p.q.z, p.q.w).normalize();
      o.body.setNextKinematicTranslation(p); o.body.setNextKinematicRotation(o.g.quaternion);
    }
    for (const [id, o] of this.map) if (o.seen !== this.frame) this.drop(id, o);
  }
  private drop(id: number, o: PropObj) { o.g.removeFromParent(); this.sim.removeBody(o.body); this.map.delete(id); }
  reset() { for (const [id, o] of this.map) this.drop(id, o); }
  dispose() { this.reset(); for (const m of this.models.values()) { m.solid.dispose(); m.hull?.dispose(); m.glow?.dispose(); } this.solid.dispose(); this.ink.dispose(); this.glow.dispose(); }
}

interface Ball { body: RAPIER.RigidBody; g: THREE.Object3D; r: number; age: number; kind: number; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }
const MAX_BALLS = 56, LIFE = 6, MELT = 1.6;

export class Corpses {
  readonly root = new THREE.Group();
  private balls: Ball[] = [];
  constructor(private sim: SimWorld, private assets: CharAssets, private fx: Effects) {}
  spawn(e: Extract<GameEvent, { k: "death" }>, color: string) {
    const k = KINDS[e.kind], sc = k.scale, skin = this.assets.skin(e.kind, color), [x, y, z] = e.p;
    const vx = e.v[0], vy = e.v[1], vz = e.v[2];
    // Velocity change of the whole snowman from the final blow, limited so that nothing leaves the map.
    let ix = e.i[0] / k.mass, iy = e.i[1] / k.mass, iz = e.i[2] / k.mass;
    const il = Math.hypot(ix, iy, iz), cap = il > 13 ? 13 / il : 1; ix *= cap; iy *= cap; iz *= cap;
    const boost = e.head ? 5 : 1.6, hx = ix * boost, hz = iz * boost, hl = Math.hypot(hx, hz), hc = hl > 11 ? 11 / hl : 1;
    const body = new THREE.Group(), bm = new THREE.Mesh(this.assets.bodyGeo, skin.body); bm.castShadow = bm.receiveShadow = true;
    body.add(bm, new THREE.Mesh(this.assets.bodyGeo, skin.hull));
    const head = new THREE.Group(), hm = new THREE.Mesh(this.assets.headGeo, skin.head); hm.castShadow = hm.receiveShadow = true;
    head.add(hm, new THREE.Mesh(this.assets.headGeo, skin.hull), modelGroup(skin.neck, this.assets.solid, skin.hull, this.assets.glow));
    body.scale.setScalar(sc); head.scale.setScalar(sc);
    const j = () => (Math.random() - 0.5) * 1.6;
    this.add(body, x, y + BODY_Y * sc + 0.02, z, BODY_R * sc, k.mass * 0.85, vx + ix + j() * 0.3, vy + iy * 0.6 + 1, vz + iz + j() * 0.3, e.yaw, e.kind);
    this.add(head, x, y + HEAD_Y * sc + 0.06, z, HEAD_R * sc, k.mass * 0.15, vx + hx * hc + j(), vy + Math.min(8, Math.abs(iy) * boost * 0.5 + (e.head ? 5.5 : 3.2)), vz + hz * hc + j(), e.yaw, e.kind);
    const p = { x, y: y + 1.05 * sc, z };
    this.fx.chunks.burst(p, { x: ix * 0.12, y: 0.7, z: iz * 0.12 }, 22, 5.5, 0.17 * sc, 1, skin.color === color && e.kind === 0 ? "#ffffff" : skin.color, 14, y < 0.3 ? 0.02 : -9);
    for (let i = 0; i < 6; i++) this.fx.puffs.add(p.x + j() * 0.3, p.y + j() * 0.3, p.z + j() * 0.3, j() * 2 + ix * 0.3, 1 + j(), j() * 2 + iz * 0.3, 0.42 * sc, 0.55, i % 2 ? "#ffffff" : "#d9e7ff");
  }
  private add(g: THREE.Object3D, x: number, y: number, z: number, r: number, mass: number, vx: number, vy: number, vz: number, yaw: number, kind: number) {
    while (this.balls.length >= MAX_BALLS) this.remove(0);
    const w = this.sim.world, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const body = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(q).setLinvel(vx, vy, vz)
      .setAngvel({ x: vz / r, y: (Math.random() - 0.5) * 4, z: -vx / r }).setLinearDamping(0.25).setAngularDamping(0.9).setCcdEnabled(true));
    w.createCollider(RAPIER.ColliderDesc.ball(r).setMass(mass).setFriction(0.9).setRestitution(0.4).setCollisionGroups(groups(G.Debris, G.Static | G.Clip | G.Prop | G.Debris)), body);
    this.root.add(g); g.position.set(x, y, z); g.quaternion.copy(q);
    this.balls.push({ body, g, r, age: 0, kind, p0: g.position.clone(), p1: g.position.clone(), q0: q.clone(), q1: q.clone() });
  }
  private remove(i: number) { const b = this.balls[i]; b.g.removeFromParent(); this.sim.world.removeRigidBody(b.body); this.balls.splice(i, 1); }
  /** Call after every physics step. */
  stepped() {
    for (const b of this.balls) { b.p0.copy(b.p1); b.q0.copy(b.q1); const t = b.body.translation(), r = b.body.rotation(); b.p1.set(t.x, t.y, t.z); b.q1.set(r.x, r.y, r.z, r.w); }
  }
  update(dt: number, alpha: number) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.age += dt;
      if (b.age > LIFE + MELT || b.p1.y < -10) { this.remove(i); continue; }
      b.g.position.lerpVectors(b.p0, b.p1, alpha); b.g.quaternion.slerpQuaternions(b.q0, b.q1, alpha);
      if (b.age > LIFE) { const m = 1 - (b.age - LIFE) / MELT; b.g.scale.setScalar(KINDS[b.kind].scale * Math.max(0.001, m)); b.g.position.y -= b.r * (1 - m); } // melts into the snow
    }
  }
  reset() { while (this.balls.length) this.remove(0); }
}
