// Rapier world shared by server and client: static arena colliders, materials and prop bodies.
import RAPIER from "@dimforge/rapier3d-compat";
import { DT, GRAVITY, GRENADE_MASS, GRENADE_R } from "./constants";
import { MATS, type GameMap, type Mat, type Piece } from "./map";
import { PropKind, type Quat, type V3 } from "./types";

export { RAPIER };
export const initPhysics = () => RAPIER.init();

export const G = { Static: 1, Clip: 2, Prop: 4, Char: 8, Debris: 16, Grenade: 32 } as const;
/** Rapier interaction groups: what this is, and what it touches. */
export const groups = (member: number, touches: number) => ((member << 16) | touches) >>> 0;
export const SOLID = groups(0xffff, G.Static | G.Clip | G.Prop); // what characters collide with
export const BULLET = groups(0xffff, G.Static | G.Prop); // what bullets hit (characters are tested analytically)
export const STATIC_ONLY = groups(0xffff, G.Static);
export const PROPS_ONLY = groups(0xffff, G.Prop);
export const ID_QUAT: Quat = { x: 0, y: 0, z: 0, w: 1 };
export const yawQuat = (a: number): Quat => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });

export interface PropDef { name: string; shape: "box" | "cyl" | "ball"; hx: number; hy: number; mass: number; friction: number; restitution: number; hp: number; mat: Mat }
/** box: hx = half width, hy = half height. cyl: hx = radius, hy = half height. ball: hx = radius. hp 0 = indestructible. */
export const PROPS: Record<number, PropDef> = {
  [PropKind.Crate]: { name: "Crate", shape: "box", hx: 0.5, hy: 0.5, mass: 35, friction: 0.6, restitution: 0.15, hp: 0, mat: "wood" },
  [PropKind.SmallCrate]: { name: "Small crate", shape: "box", hx: 0.3, hy: 0.3, mass: 12, friction: 0.6, restitution: 0.2, hp: 0, mat: "wood" },
  [PropKind.MetalCrate]: { name: "Metal crate", shape: "box", hx: 0.65, hy: 0.65, mass: 140, friction: 0.5, restitution: 0.15, hp: 0, mat: "metal" },
  [PropKind.Barrel]: { name: "Barrel", shape: "cyl", hx: 0.36, hy: 0.5, mass: 45, friction: 0.5, restitution: 0.25, hp: 45, mat: "metal" },
  [PropKind.IceBall]: { name: "Ice ball", shape: "ball", hx: 0.5, hy: 0.5, mass: 50, friction: 0.25, restitution: 0.45, hp: 0, mat: "ice" },
  [PropKind.Grenade]: { name: "Grenade", shape: "ball", hx: GRENADE_R, hy: GRENADE_R, mass: GRENADE_MASS, friction: 0.7, restitution: 0.45, hp: 0, mat: "metal" },
  [PropKind.Snowball]: { name: "Snowball", shape: "ball", hx: 0.25, hy: 0.25, mass: 3, friction: 0.8, restitution: 0, hp: 0, mat: "snow" },
};

/** Six local-space corners of a ramp (origin = centre of bottom face). */
export function rampPoints(w: number, l: number, h: number): Float32Array {
  const x = w / 2, z = l / 2;
  return new Float32Array([-x, 0, -z, x, 0, -z, -x, 0, z, x, 0, z, -x, h, z, x, h, z]);
}

function pieceDesc(p: Piece): RAPIER.ColliderDesc {
  switch (p.s) {
    case "box": return RAPIER.ColliderDesc.cuboid(p.half.x, p.half.y, p.half.z).setRotation(yawQuat(p.yaw));
    case "cyl": return RAPIER.ColliderDesc.cylinder(p.hh, p.r);
    case "ball": return RAPIER.ColliderDesc.ball(p.r);
    case "ramp": return RAPIER.ColliderDesc.convexHull(rampPoints(p.w, p.l, p.h))!.setRotation(yawQuat(p.yaw));
  }
}

export class SimWorld {
  readonly world: RAPIER.World;
  private readonly mats = new Map<number, Mat>();
  /** Upright static cylinders (trunks, columns, the pond) for the exact bullet test. */
  readonly cylinders: { x: number; y: number; z: number; r: number; hh: number; mat: Mat; collider: RAPIER.Collider }[] = [];
  constructor(readonly map: GameMap) {
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = DT;
    for (const p of map.pieces) {
      const m = MATS[p.mat];
      const c = this.world.createCollider(
        pieceDesc(p).setTranslation(p.pos.x, p.pos.y, p.pos.z).setFriction(m.friction).setRestitution(m.restitution)
          .setCollisionGroups(p.mat === "clip" ? groups(G.Clip, 0xffff) : groups(G.Static, 0xffff)));
      this.mats.set(c.handle, p.mat);
      if (p.s === "cyl" && p.mat !== "clip") this.cylinders.push({ ...p.pos, r: p.r, hh: p.hh, mat: p.mat, collider: c });
    }
    this.world.step();
  }
  matOf(colliderHandle: number): Mat { return this.mats.get(colliderHandle) ?? "wood"; }

  /**
   * Server: dynamic = true, a real rigid body. Client: dynamic = false, a kinematic copy that is
   * moved to the interpolated snapshot pose so that the predicted player collides with it.
   */
  addProp(kind: PropKind, pos: V3, rot: Quat, dynamic: boolean): RAPIER.RigidBody {
    const d = PROPS[kind];
    const flying = kind === PropKind.Grenade || kind === PropKind.Snowball;
    const desc = dynamic ? RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(d.shape === "box" ? 0.2 : 0.5)
      : RAPIER.RigidBodyDesc.kinematicPositionBased();
    const body = this.world.createRigidBody(desc.setTranslation(pos.x, pos.y, pos.z).setRotation(rot));
    const cd = d.shape === "box" ? RAPIER.ColliderDesc.cuboid(d.hx, d.hy, d.hx)
      : d.shape === "cyl" ? RAPIER.ColliderDesc.cylinder(d.hy, d.hx) : RAPIER.ColliderDesc.ball(d.hx);
    const c = this.world.createCollider(cd.setMass(d.mass).setFriction(d.friction).setRestitution(d.restitution)
      .setCollisionGroups(flying ? groups(G.Grenade, G.Static | G.Clip | G.Prop | G.Char) : groups(G.Prop, 0xffff)), body);
    this.mats.set(c.handle, d.mat);
    return body;
  }
  removeBody(body: RAPIER.RigidBody) {
    for (let i = 0; i < body.numColliders(); i++) this.mats.delete(body.collider(i).handle);
    this.world.removeRigidBody(body);
  }
  free() { this.world.free(); }
}
